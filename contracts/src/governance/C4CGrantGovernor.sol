// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Governor} from "@openzeppelin/contracts/governance/Governor.sol";
import {GovernorSettings} from "@openzeppelin/contracts/governance/extensions/GovernorSettings.sol";
import {GovernorCountingSimple} from "@openzeppelin/contracts/governance/extensions/GovernorCountingSimple.sol";
import {GovernorVotes} from "@openzeppelin/contracts/governance/extensions/GovernorVotes.sol";
import {GovernorTimelockControl} from "@openzeppelin/contracts/governance/extensions/GovernorTimelockControl.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";

/// @title C4CGrantGovernor
/// @notice Holders of locked C4C vote, each epoch, how the grant pool is split among charities that are already
///         vetted. Plain token voting: one unit of lock power is one vote (votes come from C4CLock: locked C4C, more
///         for longer locks and with a Founder Pass), with no identity check (owner, 2026-12-06). Passed proposals go
///         through a timelock and are paid out by the EpochDistributor.
/// @dev    `nonVoter` (the Foundation's treasury Safe) can neither vote nor propose, so the Foundation can't decide
///         grants with the C4C it holds. Quorum is absolute, in lock power. Which charities are eligible is curated by
///         the EpochDistributor's CURATOR_ROLE; this contract only decides the split.
contract C4CGrantGovernor is Governor, GovernorSettings, GovernorCountingSimple, GovernorVotes, GovernorTimelockControl {
    uint256 private immutable _quorumVotes;
    /// @notice The Foundation's treasury: never votes or proposes.
    address public immutable nonVoter;

    error TreasuryCannotVote();

    constructor(
        IVotes token_,
        TimelockController timelock_,
        uint48 votingDelay_,
        uint32 votingPeriod_,
        uint256 proposalThreshold_,
        uint256 quorumVotes_,
        address nonVoter_
    )
        Governor("C4C Grant Governor")
        GovernorSettings(votingDelay_, votingPeriod_, proposalThreshold_)
        GovernorVotes(token_)
        GovernorTimelockControl(timelock_)
    {
        _quorumVotes = quorumVotes_;
        nonVoter = nonVoter_;
    }

    /// @notice Absolute quorum in lock power (for + abstain).
    function quorum(uint256) public view override returns (uint256) {
        return _quorumVotes;
    }

    function propose(address[] memory targets, uint256[] memory values, bytes[] memory calldatas, string memory description)
        public
        override
        returns (uint256)
    {
        if (_msgSender() == nonVoter) revert TreasuryCannotVote();
        return super.propose(targets, values, calldatas, description);
    }

    function _castVote(uint256 proposalId, address account, uint8 support, string memory reason, bytes memory params)
        internal
        override
        returns (uint256)
    {
        if (account == nonVoter) revert TreasuryCannotVote();
        return super._castVote(proposalId, account, support, reason, params);
    }

    // --- required multiple-inheritance overrides ---

    function votingDelay() public view override(Governor, GovernorSettings) returns (uint256) {
        return super.votingDelay();
    }

    function votingPeriod() public view override(Governor, GovernorSettings) returns (uint256) {
        return super.votingPeriod();
    }

    function proposalThreshold() public view override(Governor, GovernorSettings) returns (uint256) {
        return super.proposalThreshold();
    }

    function state(uint256 proposalId) public view override(Governor, GovernorTimelockControl) returns (ProposalState) {
        return super.state(proposalId);
    }

    function proposalNeedsQueuing(uint256 proposalId) public view override(Governor, GovernorTimelockControl) returns (bool) {
        return super.proposalNeedsQueuing(proposalId);
    }

    function _queueOperations(
        uint256 proposalId,
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        bytes32 descriptionHash
    ) internal override(Governor, GovernorTimelockControl) returns (uint48) {
        return super._queueOperations(proposalId, targets, values, calldatas, descriptionHash);
    }

    function _executeOperations(
        uint256 proposalId,
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        bytes32 descriptionHash
    ) internal override(Governor, GovernorTimelockControl) {
        super._executeOperations(proposalId, targets, values, calldatas, descriptionHash);
    }

    function _cancel(address[] memory targets, uint256[] memory values, bytes[] memory calldatas, bytes32 descriptionHash)
        internal
        override(Governor, GovernorTimelockControl)
        returns (uint256)
    {
        return super._cancel(targets, values, calldatas, descriptionHash);
    }

    function _executor() internal view override(Governor, GovernorTimelockControl) returns (address) {
        return super._executor();
    }
}
