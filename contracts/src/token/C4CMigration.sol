// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

interface IC4CMint {
    function mint(address to, uint256 amount) external;
}

/// @title C4C migration: Polygon holders claim the new C4C on Arbitrum, 1:1
/// @notice The allocation is a Merkle tree over a snapshot of the old token on Polygon. Each leaf is
///         (account, amount, redirectable):
///
///         - redirectable = false: an ordinary wallet. Anyone may submit the claim, and the tokens are
///           always minted to `account` itself, so a relayer can pay the gas but cannot redirect them.
///         - redirectable = true: the old holder is a contract on Polygon (a pool, a Safe, a staking
///           contract) that may not exist at the same address on Arbitrum. Only the admin can settle
///           these, to a recipient the holder names, so nobody can mint them into an address without
///           an owner.
///
///         Nothing is pre-minted: tokens are minted when claimed, so an allocation nobody claims never
///         exists. The admin sets the allocation, then opens claiming; opening fixes the allocation
///         for good. The admin is a Safe.
contract C4CMigration is AccessControl, Pausable {
    IC4CMint public immutable token;

    /// @notice Root of the allocation tree (OpenZeppelin StandardMerkleTree, leaf = address, uint256, bool).
    bytes32 public merkleRoot;
    /// @notice Sum of every leaf in the tree: the most this contract will ever mint.
    uint256 public totalAllocated;
    uint256 public totalClaimed;
    /// @notice Once true the allocation can no longer change.
    bool public opened;

    mapping(bytes32 leaf => bool) public claimed;

    event AllocationSet(bytes32 merkleRoot, uint256 totalAllocated);
    event Opened(bytes32 merkleRoot, uint256 totalAllocated);
    event Claimed(address indexed account, address indexed recipient, uint256 amount, bool redirected);

    error ZeroAddress();
    error AlreadyOpen();
    error NotOpen();
    error NoAllocation();
    error AlreadyClaimed();
    error InvalidProof();
    error NeedsAdmin();
    error NotRedirectable();
    error OverAllocated();

    constructor(address token_, address admin) {
        if (token_ == address(0) || admin == address(0)) revert ZeroAddress();
        token = IC4CMint(token_);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    // ------------------------------------------------------------------ admin

    /// @notice Set or replace the allocation. Only before claiming opens.
    function setAllocation(bytes32 merkleRoot_, uint256 totalAllocated_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (opened) revert AlreadyOpen();
        if (merkleRoot_ == bytes32(0) || totalAllocated_ == 0) revert NoAllocation();
        merkleRoot = merkleRoot_;
        totalAllocated = totalAllocated_;
        emit AllocationSet(merkleRoot_, totalAllocated_);
    }

    /// @notice Open claiming. One way: the allocation is fixed from here on.
    function open() external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (opened) revert AlreadyOpen();
        if (merkleRoot == bytes32(0)) revert NoAllocation();
        opened = true;
        emit Opened(merkleRoot, totalAllocated);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    /// @notice Settle a contract holder's allocation to the recipient that holder named.
    function deliver(address account, uint256 amount, address recipient, bytes32[] calldata proof)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
        whenNotPaused
    {
        if (recipient == address(0)) revert ZeroAddress();
        _settle(account, amount, true, recipient, proof);
    }

    // ------------------------------------------------------------------ claim

    /// @notice Claim a wallet's allocation. Callable by anyone; always mints to `account`.
    function claim(address account, uint256 amount, bytes32[] calldata proof) external whenNotPaused {
        _settle(account, amount, false, account, proof);
    }

    /// @notice The leaf for an allocation, as OpenZeppelin's StandardMerkleTree hashes it.
    function leafOf(address account, uint256 amount, bool redirectable) public pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(account, amount, redirectable))));
    }

    function _settle(address account, uint256 amount, bool redirectable, address recipient, bytes32[] calldata proof) private {
        if (!opened) revert NotOpen();
        bytes32 leaf = leafOf(account, amount, redirectable);
        if (claimed[leaf]) revert AlreadyClaimed();
        if (!MerkleProof.verifyCalldata(proof, merkleRoot, leaf)) {
            // A valid leaf of the other kind was presented through the wrong door: say so plainly.
            if (MerkleProof.verifyCalldata(proof, merkleRoot, leafOf(account, amount, !redirectable))) {
                if (redirectable) revert NotRedirectable();
                revert NeedsAdmin();
            }
            revert InvalidProof();
        }
        claimed[leaf] = true;
        totalClaimed += amount;
        if (totalClaimed > totalAllocated) revert OverAllocated();
        emit Claimed(account, recipient, amount, redirectable);
        token.mint(recipient, amount);
    }
}
