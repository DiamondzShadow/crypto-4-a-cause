// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {ISanctionsList} from "./DonationRouter.sol";

/// @title BtcDonationForwarder
/// @notice One per charity: the address a BTC donation is delivered to (as USDC or cbBTC) by BOB Gateway.
///         It holds nothing for long and can only pay its own charity and the platform fee, through its router.
/// @dev Deployed as an EIP-1167 clone at a deterministic address, so a charity's donation address is known
///      before the clone exists. Funds sent there before deployment are swept on the first flush.
contract BtcDonationForwarder {
    using SafeERC20 for IERC20;

    error OnlyRouter();
    error AlreadyInitialized();

    address public router;
    address public charity;

    function initialize(address charity_) external {
        if (router != address(0)) revert AlreadyInitialized();
        router = msg.sender;
        charity = charity_;
    }

    /// @notice Pays this forwarder's whole balance of `token`: `fee` to `treasury`, the rest to the charity.
    function sweep(IERC20 token, address treasury, uint256 feeBps) external returns (uint256 amount, uint256 fee) {
        if (msg.sender != router) revert OnlyRouter();
        amount = token.balanceOf(address(this));
        fee = (amount * feeBps) / 10_000;
        if (fee > 0) token.safeTransfer(treasury, fee);
        token.safeTransfer(charity, amount - fee);
    }
}

/// @title BtcDonationRouter
/// @notice BTC donations for Crypto 4 A Cause on Base. A donor sends BTC through BOB Gateway to their chosen
///         verified charity's forwarder address (see {forwarderFor}); Gateway delivers USDC or cbBTC there. Anyone
///         may then call {flush}, which pays the charity and the platform fee in one transaction, like {DonationRouter}.
/// @dev No custody: the admin can change the fee (capped at 5%), the treasury, the sanctions list and which tokens
///      count, and can pause, but nothing here can send a forwarder's funds anywhere except its charity and the fee.
contract BtcDonationRouter is AccessControl, ReentrancyGuard, Pausable {
    /// @notice Hard ceiling on the platform fee: 500 bps = 5%.
    uint256 public constant MAX_FEE_BPS = 500;

    /// @notice The forwarder code every charity's clone runs.
    address public immutable forwarderImplementation;

    address public treasury;
    uint256 public feeBps;
    /// @notice Sanctions list checked on every flush; zero = off.
    ISanctionsList public sanctions;
    /// @notice Tokens a flush accepts (USDC, cbBTC). Keeps donation events limited to real assets.
    mapping(address => bool) public acceptedToken;
    /// @notice Charities that passed the platform's verification. Only they get a donation address and payouts,
    ///         so a {Donated} event always names a verified charity.
    mapping(address => bool) public verifiedCharity;

    /// @notice May add or remove verified charities (the platform's review server and the admin Safe).
    bytes32 public constant CURATOR_ROLE = keccak256("CURATOR_ROLE");

    event Donated(
        address indexed charity, address indexed forwarder, address indexed token, uint256 amount, uint256 toCharity, uint256 fee
    );
    event ForwarderDeployed(address indexed charity, address forwarder);
    event FeeUpdated(uint256 bps);
    event TreasuryUpdated(address treasury);
    event SanctionsListUpdated(address list);
    event TokenUpdated(address indexed token, bool accepted);
    event CharityUpdated(address indexed charity, bool verified);

    error ZeroAddress();
    error FeeTooHigh(uint256 bps);
    error TokenNotAccepted(address token);
    error NothingToFlush();
    error Sanctioned(address account);
    error InvalidCharity(address charity);
    error CharityNotVerified(address charity);

    constructor(address admin, address treasury_, uint256 feeBps_, ISanctionsList sanctions_, address[] memory tokens) {
        if (admin == address(0) || treasury_ == address(0)) revert ZeroAddress();
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh(feeBps_);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(CURATOR_ROLE, admin);
        treasury = treasury_;
        feeBps = feeBps_;
        sanctions = sanctions_;
        for (uint256 i = 0; i < tokens.length; ++i) {
            if (tokens[i] == address(0)) revert ZeroAddress();
            acceptedToken[tokens[i]] = true;
            emit TokenUpdated(tokens[i], true);
        }
        BtcDonationForwarder impl = new BtcDonationForwarder();
        impl.initialize(address(0)); // lock the implementation itself; only clones are ever used
        forwarderImplementation = address(impl);
    }

    /// @notice The address to send a BTC donation for `charity` (BOB Gateway `toUserAddress`). Stable before deployment.
    ///         Only a verified charity at a usable address gets one, so no donation address can trap funds.
    function forwarderFor(address charity) public view returns (address) {
        _checkCharity(charity);
        return _forwarder(charity);
    }

    /// @notice Splits what has arrived at `charity`'s forwarder in `token`: the charity gets it minus the fee.
    ///         Permissionless; the platform's server calls it once a Gateway order completes.
    function flush(address charity, address token)
        external
        nonReentrant
        whenNotPaused
        returns (uint256 amount, uint256 toCharity, uint256 fee)
    {
        _checkCharity(charity);
        if (!acceptedToken[token]) revert TokenNotAccepted(token);
        if (address(sanctions) != address(0) && sanctions.isSanctioned(charity)) revert Sanctioned(charity);

        address fwd = _forwarder(charity);
        if (IERC20(token).balanceOf(fwd) == 0) revert NothingToFlush();
        if (fwd.code.length == 0) {
            Clones.cloneDeterministic(forwarderImplementation, _salt(charity));
            BtcDonationForwarder(fwd).initialize(charity);
            emit ForwarderDeployed(charity, fwd);
        }
        (amount, fee) = BtcDonationForwarder(fwd).sweep(IERC20(token), treasury, feeBps);
        toCharity = amount - fee;
        emit Donated(charity, fwd, token, amount, toCharity, fee);
    }

    /// @notice Fee in basis points over the forwarder's balance, as {flush} would split it now.
    function quote(uint256 amount) external view returns (uint256 toCharity, uint256 fee) {
        fee = (amount * feeBps) / 10_000;
        toCharity = amount - fee;
    }

    function setFeeBps(uint256 bps) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (bps > MAX_FEE_BPS) revert FeeTooHigh(bps);
        feeBps = bps;
        emit FeeUpdated(bps);
    }

    function setTreasury(address t) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (t == address(0)) revert ZeroAddress();
        treasury = t;
        emit TreasuryUpdated(t);
    }

    function setSanctionsList(ISanctionsList list) external onlyRole(DEFAULT_ADMIN_ROLE) {
        sanctions = list;
        emit SanctionsListUpdated(address(list));
    }

    function setToken(address token, bool accepted) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (token == address(0)) revert ZeroAddress();
        acceptedToken[token] = accepted;
        emit TokenUpdated(token, accepted);
    }

    /// @notice Adds or removes a verified charity. Removing one stops new payouts; funds already at its forwarder
    ///         wait there (nobody can redirect them) and pay out if it is verified again.
    function setCharity(address charity, bool verified) external onlyRole(CURATOR_ROLE) {
        if (verified) _checkUsable(charity);
        verifiedCharity[charity] = verified;
        emit CharityUpdated(charity, verified);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    function _checkUsable(address charity) private view {
        if (charity == address(0) || charity == address(this) || charity == treasury || charity == forwarderImplementation) {
            revert InvalidCharity(charity);
        }
    }

    function _checkCharity(address charity) private view {
        _checkUsable(charity);
        if (!verifiedCharity[charity]) revert CharityNotVerified(charity);
    }

    function _forwarder(address charity) private view returns (address) {
        return Clones.predictDeterministicAddress(forwarderImplementation, _salt(charity));
    }

    function _salt(address charity) private pure returns (bytes32) {
        return bytes32(uint256(uint160(charity)));
    }
}
