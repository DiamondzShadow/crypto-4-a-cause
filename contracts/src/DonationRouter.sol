// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/// @notice Chainalysis's on-chain sanctions list (same address on Polygon and Arbitrum).
interface ISanctionsList {
    function isSanctioned(address addr) external view returns (bool);
}

/// @title DonationRouter
/// @notice Sends a stablecoin donation to a charity and the platform fee to the treasury Safe, in one
///         transaction. The donor sees both amounts before signing; the charity receives the rest.
/// @dev    One router per token (USDC on Polygon). The fee is capped in code at 5% and changes only
///         through the admin Safe. Funds never rest here: each donation is pulled and forwarded at once.
///         `ref` is the platform's donation id, so the server can match the on-chain event to its record.
///         Donors and charities on the sanctions list are refused (the list can be switched off by setting
///         it to the zero address, through the admin Safe).
contract DonationRouter is AccessControl, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    uint256 public constant BPS = 10_000;
    /// @notice Hard ceiling on the fee: 5%.
    uint256 public constant MAX_FEE_BPS = 500;

    IERC20 public immutable token;
    /// @notice Fee in basis points (200 = 2%).
    uint256 public feeBps;
    /// @notice Where fees go: the platform treasury Safe.
    address public treasury;
    /// @notice Sanctions list checked on every donation; zero = off.
    ISanctionsList public sanctions;

    event Donated(
        address indexed donor, address indexed charity, bytes32 indexed ref, uint256 amount, uint256 toCharity, uint256 fee
    );
    event FeeUpdated(uint256 oldBps, uint256 newBps);
    event TreasuryUpdated(address oldTreasury, address newTreasury);
    event SanctionsListUpdated(address list);

    error ZeroAddress();
    error ZeroAmount();
    error FeeTooHigh(uint256 bps);
    error SelfDonation();
    error Sanctioned(address account);

    constructor(IERC20 token_, address admin, address treasury_, uint256 feeBps_, ISanctionsList sanctions_) {
        if (address(token_) == address(0) || admin == address(0) || treasury_ == address(0)) revert ZeroAddress();
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh(feeBps_);
        token = token_;
        treasury = treasury_;
        feeBps = feeBps_;
        sanctions = sanctions_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    /// @notice The split for `amount`: what the charity gets and what the fee is.
    function quote(uint256 amount) public view returns (uint256 toCharity, uint256 fee) {
        fee = (amount * feeBps) / BPS;
        toCharity = amount - fee;
    }

    /// @notice Donate `amount` to `charity`. The donor must have approved this router for `amount`.
    function donate(address charity, uint256 amount, bytes32 ref) public nonReentrant whenNotPaused {
        if (charity == address(0)) revert ZeroAddress();
        if (charity == address(this) || charity == treasury) revert SelfDonation();
        if (amount == 0) revert ZeroAmount();
        if (address(sanctions) != address(0)) {
            if (sanctions.isSanctioned(msg.sender)) revert Sanctioned(msg.sender);
            if (sanctions.isSanctioned(charity)) revert Sanctioned(charity);
        }
        (uint256 toCharity, uint256 fee) = quote(amount);
        token.safeTransferFrom(msg.sender, charity, toCharity);
        if (fee > 0) token.safeTransferFrom(msg.sender, treasury, fee);
        emit Donated(msg.sender, charity, ref, amount, toCharity, fee);
    }

    /// @notice Same as `donate`, approving with an EIP-2612 signature so it takes one transaction.
    /// @dev    A failed permit (already used, or a token that rejects it) is ignored when the allowance is
    ///         already enough, so a front-run permit can't block the donation.
    function donateWithPermit(address charity, uint256 amount, bytes32 ref, uint256 deadline, uint8 v, bytes32 r, bytes32 s)
        external
    {
        try IERC20Permit(address(token)).permit(msg.sender, address(this), amount, deadline, v, r, s) {} catch {}
        donate(charity, amount, ref);
    }

    function setFeeBps(uint256 newBps) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newBps > MAX_FEE_BPS) revert FeeTooHigh(newBps);
        emit FeeUpdated(feeBps, newBps);
        feeBps = newBps;
    }

    function setTreasury(address newTreasury) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newTreasury == address(0)) revert ZeroAddress();
        emit TreasuryUpdated(treasury, newTreasury);
        treasury = newTreasury;
    }

    function setSanctionsList(ISanctionsList list) external onlyRole(DEFAULT_ADMIN_ROLE) {
        sanctions = list;
        emit SanctionsListUpdated(address(list));
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}
