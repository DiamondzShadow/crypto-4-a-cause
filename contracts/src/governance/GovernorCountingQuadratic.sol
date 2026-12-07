// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Governor} from "@openzeppelin/contracts/governance/Governor.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @title GovernorCountingQuadratic
/// @notice Quadratic vote counting: a voter's influence is `sqrt(stake)`, so 100× the stake buys
///         only 10× the influence — directly blunting C4C's token concentration (design §6). An
///         optional per-voter cap on the post-sqrt weight is a belt-and-suspenders backstop.
/// @dev    Mirrors GovernorCountingSimple's storage/logic but applies the quadratic curve in
///         {_countVote}. Quorum is compared in the same sqrt-weighted units (see {GrantGovernor}).
///
///         IMPORTANT: quadratic voting is only meaningful with sybil resistance — otherwise a
///         whale splits stake across wallets to beat the curve. Production MUST gate voting behind
///         a one-identity-per-voter check (Sumsub → ComplianceRegistry). This module does the math;
///         the identity gate is a separate concern (not enforced in this testnet prototype).
abstract contract GovernorCountingQuadratic is Governor {
    enum VoteType {
        Against,
        For,
        Abstain
    }

    struct ProposalVote {
        uint256 againstVotes;
        uint256 forVotes;
        uint256 abstainVotes;
        mapping(address voter => bool) hasVoted;
    }

    mapping(uint256 proposalId => ProposalVote) private _proposalVotes;

    // solhint-disable-next-line func-name-mixedcase
    function COUNTING_MODE() public pure virtual override returns (string memory) {
        return "support=bravo&quorum=for,abstain&weighting=quadratic";
    }

    function hasVoted(uint256 proposalId, address account) public view virtual override returns (bool) {
        return _proposalVotes[proposalId].hasVoted[account];
    }

    /// @notice The current sqrt-weighted tallies for a proposal.
    function proposalVotes(uint256 proposalId)
        public
        view
        virtual
        returns (uint256 againstVotes, uint256 forVotes, uint256 abstainVotes)
    {
        ProposalVote storage pv = _proposalVotes[proposalId];
        return (pv.againstVotes, pv.forVotes, pv.abstainVotes);
    }

    function _quorumReached(uint256 proposalId) internal view virtual override returns (bool) {
        ProposalVote storage pv = _proposalVotes[proposalId];
        return quorum(proposalSnapshot(proposalId)) <= pv.forVotes + pv.abstainVotes;
    }

    function _voteSucceeded(uint256 proposalId) internal view virtual override returns (bool) {
        return _proposalVotes[proposalId].forVotes > _proposalVotes[proposalId].againstVotes;
    }

    function _countVote(
        uint256 proposalId,
        address account,
        uint8 support,
        uint256 totalWeight,
        bytes memory // params
    ) internal virtual override returns (uint256) {
        ProposalVote storage pv = _proposalVotes[proposalId];
        if (pv.hasVoted[account]) revert GovernorAlreadyCastVote(account);
        pv.hasVoted[account] = true;

        // Quadratic curve: influence = sqrt(stake). Optional cap on the post-sqrt weight.
        uint256 weight = Math.sqrt(totalWeight);
        uint256 cap = _voteWeightCap();
        if (cap != 0 && weight > cap) weight = cap;

        if (support == uint8(VoteType.Against)) {
            pv.againstVotes += weight;
        } else if (support == uint8(VoteType.For)) {
            pv.forVotes += weight;
        } else if (support == uint8(VoteType.Abstain)) {
            pv.abstainVotes += weight;
        } else {
            revert GovernorInvalidVoteType();
        }

        return weight;
    }

    /// @dev Maximum effective (post-sqrt) weight one voter may contribute. 0 = uncapped.
    function _voteWeightCap() internal view virtual returns (uint256);
}
