// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {GrantPool} from "./GrantPool.sol";

/// @title EpochDistributor
/// @notice Executes a passed grant-allocation vote: splits the current {GrantPool} balance across
///         eligible charities by the weights the DAO approved. Only the governance executor (the
///         Timelock behind {GrantGovernor}) may distribute; eligibility is curated separately by an
///         admin/compliance role — the DAO votes *allocation*, not *eligibility* (design §2).
/// @dev    Phase 2 of docs/GOVERNANCE-DESIGN.md. Holds SPENDER_ROLE on the GrantPool.
contract EpochDistributor is AccessControl, ReentrancyGuard {
    /// @notice Governance executor (the Timelock). Only it can distribute an epoch.
    bytes32 public constant EXECUTOR_ROLE = keccak256("EXECUTOR_ROLE");
    /// @notice Curates the eligible-charity set (admin + ComplianceRegistry in production).
    bytes32 public constant CURATOR_ROLE = keccak256("CURATOR_ROLE");

    uint256 public constant BPS = 10_000;

    GrantPool public immutable pool;

    /// @notice Charities allowed to receive grants. Only the curator changes this.
    mapping(address charity => bool) public eligible;

    /// @notice Monotonic epoch counter; one distribution per executed proposal.
    uint256 public currentEpoch;

    event EligibilitySet(address indexed charity, bool eligible);
    event EpochDistributed(uint256 indexed epoch, uint256 poolBalance, uint256 recipients);
    event GrantPaid(uint256 indexed epoch, address indexed charity, uint256 weightBps, uint256 amount);

    error ZeroAddress();
    error LengthMismatch();
    error NoRecipients();
    error WeightsNot100(uint256 sumBps);
    error NotEligible(address charity);
    error EmptyPool();

    /// @param pool_    The GrantPool this distributor spends from (must grant it SPENDER_ROLE).
    /// @param admin    DEFAULT_ADMIN_ROLE (a Safe) — can manage roles.
    /// @param executor EXECUTOR_ROLE (the governance Timelock).
    /// @param curator  CURATOR_ROLE (admin/compliance) — maintains the eligible set.
    constructor(GrantPool pool_, address admin, address executor, address curator) {
        if (address(pool_) == address(0) || admin == address(0) || executor == address(0) || curator == address(0)) {
            revert ZeroAddress();
        }
        pool = pool_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(EXECUTOR_ROLE, executor);
        _grantRole(CURATOR_ROLE, curator);
    }

    /// @notice Add/remove a charity from the eligible set. CURATOR_ROLE only.
    function setEligible(address charity, bool ok) external onlyRole(CURATOR_ROLE) {
        if (charity == address(0)) revert ZeroAddress();
        eligible[charity] = ok;
        emit EligibilitySet(charity, ok);
    }

    /// @notice Distribute the entire current pool balance across `charities` by `weightsBps`.
    ///         Callable only by the governance executor (Timelock) — i.e. only via a passed vote.
    /// @dev    Weights must sum to 10_000 and every recipient must be eligible at execution time.
    ///         Amounts are computed against a single balance snapshot; rounding dust (< #recipients
    ///         wei) is left in the pool for the next epoch.
    function distributeEpoch(address[] calldata charities, uint256[] calldata weightsBps)
        external
        onlyRole(EXECUTOR_ROLE)
        nonReentrant
        returns (uint256 epoch)
    {
        uint256 n = charities.length;
        if (n != weightsBps.length) revert LengthMismatch();
        if (n == 0) revert NoRecipients();

        uint256 sum;
        for (uint256 i = 0; i < n; i++) {
            if (!eligible[charities[i]]) revert NotEligible(charities[i]);
            sum += weightsBps[i];
        }
        if (sum != BPS) revert WeightsNot100(sum);

        uint256 poolBalance = pool.balance();
        if (poolBalance == 0) revert EmptyPool();

        epoch = ++currentEpoch;
        for (uint256 i = 0; i < n; i++) {
            uint256 amount = (poolBalance * weightsBps[i]) / BPS;
            if (amount > 0) {
                pool.disburse(charities[i], amount);
                emit GrantPaid(epoch, charities[i], weightsBps[i], amount);
            }
        }
        emit EpochDistributed(epoch, poolBalance, n);
    }
}
