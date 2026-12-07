// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Governor} from "@openzeppelin/contracts/governance/Governor.sol";
import {GovernorSettings} from "@openzeppelin/contracts/governance/extensions/GovernorSettings.sol";
import {GovernorVotes} from "@openzeppelin/contracts/governance/extensions/GovernorVotes.sol";
import {GovernorTimelockControl} from "@openzeppelin/contracts/governance/extensions/GovernorTimelockControl.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {GovernorCountingQuadratic} from "./GovernorCountingQuadratic.sol";

/// @notice Minimal view over the ComplianceRegistry (or any KYC registry) used to gate voting to
///         verified, unique identities. `canHold` is true only for a Sumsub-verified address.
interface IIdentityRegistry {
    function canHold(address account) external view returns (bool);
}

/// @title GrantGovernor
/// @notice DAO that votes, each epoch, how to allocate the Community Grant Pool across pre-vetted
///         charities (design §6). Voting power = C4C votes under a quadratic curve with a per-voter
///         cap; passed proposals queue through a Timelock and are executed by the EpochDistributor.
/// @dev    Phase 2 of docs/GOVERNANCE-DESIGN.md. Uses an ABSOLUTE quorum (in sqrt-weighted units)
///         rather than a fraction of supply, since a fraction-of-supply quorum is meaningless once
///         votes are sqrt-scaled. Charity *eligibility* is not governed here — it is curated by the
///         EpochDistributor's CURATOR_ROLE (admin/compliance). The DAO only decides *allocation*.
contract GrantGovernor is Governor, GovernorSettings, GovernorCountingQuadratic, GovernorVotes, GovernorTimelockControl {
    uint256 private immutable _quorumVotes; // absolute quorum, in sqrt-weighted units
    uint256 private immutable _voteCap; // per-voter cap on post-sqrt weight (0 = uncapped)

    /// @notice Identity/KYC registry gating who may vote. When set, only `canHold`-verified (unique,
    ///         Sumsub-KYC'd) addresses can cast a vote — the sybil resistance that makes quadratic
    ///         voting meaningful. address(0) disables the gate (testnet only).
    IIdentityRegistry public identityRegistry;

    event IdentityRegistrySet(address indexed registry);

    error NotIdentityVerified(address account);

    /// @param token_             C4C votes token (ERC20Votes).
    /// @param timelock_          Timelock that owns execution (holds EXECUTOR_ROLE on EpochDistributor).
    /// @param votingDelay_       Blocks between proposal and voting start.
    /// @param votingPeriod_      Blocks the vote stays open.
    /// @param proposalThreshold_ Min votes to create a proposal.
    /// @param quorumVotes_       Absolute quorum in sqrt-weighted units (for + abstain).
    /// @param voteCap_           Max post-sqrt weight per voter (0 = uncapped).
    /// @param identityRegistry_  KYC registry (ComplianceRegistry) gating voters. address(0) = no gate.
    constructor(
        IVotes token_,
        TimelockController timelock_,
        uint48 votingDelay_,
        uint32 votingPeriod_,
        uint256 proposalThreshold_,
        uint256 quorumVotes_,
        uint256 voteCap_,
        IIdentityRegistry identityRegistry_
    )
        Governor("C4C Grant Governor")
        GovernorSettings(votingDelay_, votingPeriod_, proposalThreshold_)
        GovernorVotes(token_)
        GovernorTimelockControl(timelock_)
    {
        _quorumVotes = quorumVotes_;
        _voteCap = voteCap_;
        identityRegistry = identityRegistry_;
        emit IdentityRegistrySet(address(identityRegistry_));
    }

    /// @notice Update the identity/KYC registry. Governance-controlled (via a passed proposal +
    ///         timelock), so the DAO can migrate the gate or, deliberately, turn it off/on.
    function setIdentityRegistry(IIdentityRegistry registry) external onlyGovernance {
        identityRegistry = registry;
        emit IdentityRegistrySet(address(registry));
    }

    /// @dev Gate every vote on identity verification when a registry is configured.
    function _castVote(uint256 proposalId, address account, uint8 support, string memory reason, bytes memory params)
        internal
        override
        returns (uint256)
    {
        IIdentityRegistry reg = identityRegistry;
        if (address(reg) != address(0) && !reg.canHold(account)) {
            revert NotIdentityVerified(account);
        }
        return super._castVote(proposalId, account, support, reason, params);
    }

    /// @notice Absolute quorum in sqrt-weighted units (independent of timepoint).
    function quorum(uint256) public view override returns (uint256) {
        return _quorumVotes;
    }

    function _voteWeightCap() internal view override returns (uint256) {
        return _voteCap;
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

    function state(uint256 proposalId)
        public
        view
        override(Governor, GovernorTimelockControl)
        returns (ProposalState)
    {
        return super.state(proposalId);
    }

    function proposalNeedsQueuing(uint256 proposalId)
        public
        view
        override(Governor, GovernorTimelockControl)
        returns (bool)
    {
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

    function _cancel(
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        bytes32 descriptionHash
    ) internal override(Governor, GovernorTimelockControl) returns (uint256) {
        return super._cancel(targets, values, calldatas, descriptionHash);
    }

    function _executor() internal view override(Governor, GovernorTimelockControl) returns (address) {
        return super._executor();
    }
}
