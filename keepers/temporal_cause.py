#!/usr/bin/env python3
"""
temporal_cause.py — the C4C Phase C keepers on Temporal Cloud (reuses the BRMG namespace).

Durable execution, retries, and UI visibility for the cause-IP loop. Activities do ALL I/O
(web3, Mongo, Confluent) by delegating to the keeper modules; workflows only orchestrate, so
they stay deterministic. Heavy imports live INSIDE activities (clean workflow sandbox) — same
shape as BRMG's temporal_vcpm.py.

Env: ~/.temporal-cloud.env (TEMPORAL_ADDRESS / TEMPORAL_NAMESPACE / TEMPORAL_API_KEY);
     C4C_TASK_QUEUE (default 'c4c-keepers'). All keeper env from ~/.c4c-keepers.env.

  python temporal_cause.py worker      # run the worker
  python temporal_cause.py trigger bridge|royalty|endowment|register [--execute]
  python temporal_cause.py schedule    # create the recurring schedules
"""
import asyncio
import os
import sys
import time
from datetime import timedelta

from temporalio import activity, workflow
from temporalio.client import (
    Client, Schedule, ScheduleActionStartWorkflow, ScheduleIntervalSpec, ScheduleSpec,
)
from temporalio.common import RetryPolicy
from temporalio.worker import Worker

from common import load_env

load_env("~/.temporal-cloud.env")
TASK_QUEUE = os.environ.get("C4C_TASK_QUEUE", "c4c-keepers")
RETRY = RetryPolicy(maximum_attempts=3, initial_interval=timedelta(seconds=10))


# --- activities (I/O lives here) ------------------------------------------

@activity.defn
async def act_bridge(execute: bool) -> list:
    import cause_bridge
    return cause_bridge.sync(execute=execute)


@activity.defn
async def act_royalty(execute: bool) -> list:
    import cause_royalty_loop
    return cause_royalty_loop.run(execute=execute)


@activity.defn
async def act_endowment(execute: bool) -> dict:
    import cause_endowment
    return cause_endowment.run(execute=execute)


@activity.defn
async def act_register(execute: bool) -> list:
    import cause_register
    return cause_register.run(execute=execute)


# --- workflows (orchestration only) ---------------------------------------

def _opts():
    return dict(start_to_close_timeout=timedelta(minutes=10), retry_policy=RETRY)


@workflow.defn
class BridgeWorkflow:
    @workflow.run
    async def run(self, execute: bool = False) -> list:
        return await workflow.execute_activity(act_bridge, execute, **_opts())


@workflow.defn
class RoyaltyWorkflow:
    @workflow.run
    async def run(self, execute: bool = False) -> list:
        return await workflow.execute_activity(act_royalty, execute, **_opts())


@workflow.defn
class EndowmentWorkflow:
    @workflow.run
    async def run(self, execute: bool = False) -> dict:
        return await workflow.execute_activity(act_endowment, execute, **_opts())


@workflow.defn
class RegisterWorkflow:
    @workflow.run
    async def run(self, execute: bool = False) -> list:
        return await workflow.execute_activity(act_register, execute, **_opts())


WORKFLOWS = {
    "bridge": (BridgeWorkflow, "c4c-bridge", timedelta(minutes=5)),
    "royalty": (RoyaltyWorkflow, "c4c-royalty", timedelta(days=1)),
    "endowment": (EndowmentWorkflow, "c4c-endowment", timedelta(days=1)),
    "register": (RegisterWorkflow, "c4c-register", None),  # triggered, not scheduled
}


async def _client():
    return await Client.connect(
        os.environ["TEMPORAL_ADDRESS"],
        namespace=os.environ["TEMPORAL_NAMESPACE"],
        api_key=os.environ.get("TEMPORAL_API_KEY"),
        tls=True,
    )


async def run_worker():
    client = await _client()
    worker = Worker(
        client, task_queue=TASK_QUEUE,
        workflows=[BridgeWorkflow, RoyaltyWorkflow, EndowmentWorkflow, RegisterWorkflow],
        activities=[act_bridge, act_royalty, act_endowment, act_register],
    )
    print(f"[c4c] worker on {TASK_QUEUE}")
    await worker.run()


async def trigger(which, execute):
    wf, wid, _ = WORKFLOWS[which]
    client = await _client()
    # unique id per trigger so repeat runs aren't rejected as duplicate workflow ids
    result = await client.execute_workflow(wf.run, execute, id=f"{wid}-{int(time.time())}", task_queue=TASK_QUEUE)
    print(result)


async def make_schedules():
    client = await _client()
    # Honor the repo's dry-run-by-default safety: scheduled runs are DRY unless explicitly
    # opted in (C4C_SCHEDULE_EXECUTE=1), so creating schedules can't silently go live.
    live = os.environ.get("C4C_SCHEDULE_EXECUTE") == "1"
    for name, (wf, wid, interval) in WORKFLOWS.items():
        if interval is None:
            continue
        await client.create_schedule(
            f"{wid}-sched",
            Schedule(
                action=ScheduleActionStartWorkflow(
                    wf.run, live, id=f"{wid}-scheduled", task_queue=TASK_QUEUE
                ),
                spec=ScheduleSpec(intervals=[ScheduleIntervalSpec(every=interval)]),
            ),
        )
        print(f"scheduled {name} every {interval} (execute={live})")


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "worker"
    execute = "--execute" in sys.argv
    if cmd == "worker":
        asyncio.run(run_worker())
    elif cmd == "trigger":
        which = sys.argv[2] if len(sys.argv) > 2 else "bridge"
        asyncio.run(trigger(which, execute))
    elif cmd == "schedule":
        asyncio.run(make_schedules())
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
