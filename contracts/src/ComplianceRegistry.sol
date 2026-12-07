// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title ComplianceRegistry
/// @notice KYC / accreditation allowlist for the C4C cause-IP *security* side (the backer
///         tranche of {CauseRoyaltyShare}). ERC-1404-style: a restricted token delegates its
///         transfer checks here. Status is a per-address bitmask so one record encodes several
///         orthogonal facts (KYC done, accredited, US person, frozen) without storage migrations.
/// @dev    Native, BRMG-patterned (docs/CAUSE-IP-DESIGN.md §3.4). Fed by the existing Sumsub
///         KYC pipeline. The non-financial "supporter badge" path does NOT consult this registry.
contract ComplianceRegistry is AccessControl {
    /// @dev May add/remove investors and toggle their flags.
    bytes32 public constant COMPLIANCE_ROLE = keccak256("COMPLIANCE_ROLE");

    // ── status bits ───────────────────────────────────────────────
    uint256 public constant KYC = 1 << 0; // identity verified
    uint256 public constant ACCREDITED = 1 << 1; // accredited / qualified investor
    uint256 public constant US_PERSON = 1 << 2; // subject to US restrictions
    uint256 public constant FROZEN = 1 << 3; // sanctioned / blocked

    // ── ERC-1404 restriction codes ────────────────────────────────
    uint8 public constant OK = 0;
    uint8 public constant FROM_NOT_ALLOWED = 1;
    uint8 public constant TO_NOT_ALLOWED = 2;
    uint8 public constant TO_FROZEN = 3;
    uint8 public constant FROM_FROZEN = 4;
    uint8 public constant TO_NOT_ACCREDITED = 5;
    uint8 public constant TO_US_PERSON_RESTRICTED = 6;

    /// @notice address => status bitmask. 0 == unknown wallet (no KYC).
    mapping(address account => uint256) public status;

    /// @notice When true, a recipient must be ACCREDITED (not merely KYC'd) to receive shares —
    ///         set during a Reg D 506(c) / Reg A+ restricted phase.
    bool public requireAccredited;

    /// @notice When true, US persons may NOT hold/receive shares — set during a Reg S
    ///         (non-US) offering phase so the US_PERSON flag is actually honored.
    bool public restrictUSPersons;

    event StatusSet(address indexed account, uint256 status);
    event RequireAccreditedSet(bool required);
    event RestrictUSPersonsSet(bool restricted);

    error ZeroAddress();

    constructor(address admin) {
        if (admin == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function setStatus(address account, uint256 newStatus) external onlyRole(COMPLIANCE_ROLE) {
        if (account == address(0)) revert ZeroAddress();
        status[account] = newStatus;
        emit StatusSet(account, newStatus);
    }

    function setRequireAccredited(bool required) external onlyRole(DEFAULT_ADMIN_ROLE) {
        requireAccredited = required;
        emit RequireAccreditedSet(required);
    }

    function setRestrictUSPersons(bool restricted) external onlyRole(DEFAULT_ADMIN_ROLE) {
        restrictUSPersons = restricted;
        emit RestrictUSPersonsSet(restricted);
    }

    /// @notice Whether `account` may *hold* a share (primary mint / allocation gate).
    function canHold(address account) public view returns (bool) {
        uint256 s = status[account];
        if ((s & KYC) == 0) return false;
        if ((s & FROZEN) != 0) return false;
        if (requireAccredited && (s & ACCREDITED) == 0) return false;
        if (restrictUSPersons && (s & US_PERSON) != 0) return false;
        return true;
    }

    /// @notice ERC-1404: returns a non-zero restriction code if the transfer is disallowed.
    function detectTransferRestriction(address from, address to, uint256)
        public
        view
        returns (uint8)
    {
        if ((status[from] & FROZEN) != 0) return FROM_FROZEN;
        if ((status[to] & FROZEN) != 0) return TO_FROZEN;
        if ((status[from] & KYC) == 0) return FROM_NOT_ALLOWED;
        if ((status[to] & KYC) == 0) return TO_NOT_ALLOWED;
        if (requireAccredited && (status[to] & ACCREDITED) == 0) return TO_NOT_ACCREDITED;
        if (restrictUSPersons && (status[to] & US_PERSON) != 0) return TO_US_PERSON_RESTRICTED;
        return OK;
    }

    /// @notice ERC-1404: human-readable reason for a restriction code.
    function messageForTransferRestriction(uint8 code) external pure returns (string memory) {
        if (code == FROM_NOT_ALLOWED) return "sender not KYC'd";
        if (code == TO_NOT_ALLOWED) return "recipient not KYC'd";
        if (code == TO_FROZEN) return "recipient frozen";
        if (code == FROM_FROZEN) return "sender frozen";
        if (code == TO_NOT_ACCREDITED) return "recipient not accredited";
        if (code == TO_US_PERSON_RESTRICTED) return "recipient is a restricted US person";
        return "ok";
    }
}
