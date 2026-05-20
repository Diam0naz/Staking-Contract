// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import "./C4Token.sol";
import "./C4Reward.sol";

// ================================================================
//  StakingContract
//
//  Flow:
//    STAKE:
//      1. User approves StakingContract to spend their C4Token
//      2. User calls stake(amount)
//      3. C4Token moves from user → this contract
//      4. C4Reward minted 1:1 → user's wallet immediately
//
//    WITHDRAW:
//      1. User calls withdraw(amount) — no pre-approval needed
//      2. StakingContract burns C4Reward directly from user
//         (staking contract is the trusted minter on C4Reward)
//      3. C4Token returned from this contract → user's wallet
//
//  Security:
//    • Reentrancy guard on stake and withdraw
//    • Checks-Effects-Interactions pattern strictly followed
//    • Partial withdrawals supported
// ================================================================

/// @notice Thrown when stake or withdraw amount is zero
error Staking__ZeroAmount();

/// @notice Thrown when user tries to withdraw more than they have staked
error Staking__WithdrawExceedsStake();

/// @notice Thrown when user does not hold enough C4Reward to cover their withdrawal
error Staking__InsufficientXReward();

/// @notice Thrown when a zero address is provided during construction
error Staking__ZeroAddress();

/// @notice Thrown when a reentrant call is detected
error Staking__Reentrant();

/// @title StakingContract
/// @notice Accepts C4Token deposits, issues C4Reward receipts 1:1 on stake,
///         burns C4Reward and returns C4Token on withdrawal.
contract StakingContract {

    // ── Token References ──────────────────────────────────────

    /// @notice The token users stake into this contract
    C4Token  public immutable c4Token;

    /// @notice The receipt token minted to stakers and burned on withdrawal
    C4Reward public immutable c4Reward;

    // ── State ─────────────────────────────────────────────────

    /// @notice The contract owner
    address public owner;

    /// @notice Running total of all C4Token currently held in this contract
    uint256 public totalStaked;

    /// @notice Stake record per user
    struct StakeInfo {
        uint256 amount;     // C4Token staked by this user
        uint256 stakedAt;   // timestamp of their most recent stake
    }

    /// @notice Staker address => their stake record
    mapping(address => StakeInfo) public stakes;

    // ── Reentrancy Guard ──────────────────────────────────────

    bool private _locked;

    modifier nonReentrant() {
        if (_locked) revert Staking__Reentrant();
        _locked = true;
        _;
        _locked = false;
    }

    // ── Events ────────────────────────────────────────────────

    /// @notice Emitted when a user stakes C4Token
    /// @param staker    Wallet address of the staker
    /// @param amount    Amount of C4Token staked
    /// @param reward    Amount of C4Reward minted to the staker
    /// @param timestamp Block time of the stake
    event Staked(
        address indexed staker,
        uint256 amount,
        uint256 reward,
        uint256 timestamp
    );

    /// @notice Emitted when a user withdraws their staked C4Token
    /// @param staker    Wallet address of the withdrawer
    /// @param amount    Amount of C4Token returned
    /// @param burned    Amount of C4Reward burned
    /// @param timestamp Block time of the withdrawal
    event Withdrawn(
        address indexed staker,
        uint256 amount,
        uint256 burned,
        uint256 timestamp
    );

    /// @notice Emitted when the full stake is withdrawn and record is cleared
    event StakeCleared(address indexed staker);

    // ── Constructor ───────────────────────────────────────────

    /// @notice Deploy the staking contract.
    ///         After deployment, call C4Reward.setMinter(address(this))
    ///         to grant this contract mint/burn rights on C4Reward.
    /// @param _c4Token   Address of the deployed C4Token contract
    /// @param _c4Reward  Address of the deployed C4Reward contract
    constructor(address _c4Token, address _c4Reward) {
        if (_c4Token  == address(0)) revert Staking__ZeroAddress();
        if (_c4Reward == address(0)) revert Staking__ZeroAddress();

        c4Token  = C4Token(_c4Token);
        c4Reward = C4Reward(_c4Reward);
        owner   = msg.sender;
    }

    // ── Core: Stake ───────────────────────────────────────────

    /// @notice Stake C4Token into this contract and receive C4Reward 1:1 immediately.
    ///
    ///         Before calling, the user must approve this contract:
    ///           C4Token.approve(address(stakingContract), amount)
    ///
    /// @param amount  Amount of C4Token to stake (in raw units)
    function stake(uint256 amount) external nonReentrant {
        if (amount == 0) revert Staking__ZeroAmount();

        // ── Effects (update state before any external call) ───
        stakes[msg.sender].amount   += amount;
        stakes[msg.sender].stakedAt  = block.timestamp;
        totalStaked                 += amount;

        // ── Interactions ──────────────────────────────────────

        // Pull C4Token from user into this contract
        // Reverts automatically if user has insufficient balance or allowance
        c4Token.transferFrom(msg.sender, address(this), amount);

        // Mint C4Reward 1:1 to the staker immediately
        c4Reward.mint(msg.sender, amount);

        emit Staked(msg.sender, amount, amount, block.timestamp);
    }

    // ── Core: Withdraw ────────────────────────────────────────

    /// @notice Withdraw staked C4Token. C4Reward is burned from your wallet 1:1.
    ///
    ///         No pre-approval needed — the staking contract burns C4Reward
    ///         directly as the trusted minter.
    ///
    ///         Partial withdrawals are supported. If you staked 100 and
    ///         call withdraw(40), you get 40 C4Token back and keep 60 staked.
    ///
    /// @param amount  Amount of C4Token to withdraw (must be <= your staked amount)
    function withdraw(uint256 amount) external nonReentrant {
        if (amount == 0) revert Staking__ZeroAmount();

        StakeInfo storage userStake = stakes[msg.sender];

        // Must have enough staked
        if (userStake.amount < amount) revert Staking__WithdrawExceedsStake();

        // Must still hold the C4Reward tokens in their wallet
        // (if they transferred C4Reward away they can no longer withdraw)
        if (c4Reward.balanceOf(msg.sender) < amount)
            revert Staking__InsufficientXReward();

        // ── Effects ───────────────────────────────────────────
        userStake.amount -= amount;
        totalStaked      -= amount;

        // Clear the record entirely if fully withdrawn
        if (userStake.amount == 0) {
            delete stakes[msg.sender];
            emit StakeCleared(msg.sender);
        }

        // ── Interactions ──────────────────────────────────────

        // Burn C4Reward from user's wallet — no approval needed
        // because StakingContract is the minter on C4Reward
        c4Reward.burn(msg.sender, amount);

        // Return C4Token to the user
        c4Token.transfer(msg.sender, amount);

        emit Withdrawn(msg.sender, amount, amount, block.timestamp);
    }

    // ── Convenience: Withdraw Everything ─────────────────────

    /// @notice Withdraw your entire staked balance in one call.
    function withdrawAll() external nonReentrant {
        StakeInfo storage userStake = stakes[msg.sender];
        uint256 amount = userStake.amount;

        if (amount == 0) revert Staking__ZeroAmount();

        if (c4Reward.balanceOf(msg.sender) < amount)
            revert Staking__InsufficientXReward();

        // ── Effects ───────────────────────────────────────────
        totalStaked -= amount;
        delete stakes[msg.sender];

        // ── Interactions ──────────────────────────────────────
        c4Reward.burn(msg.sender, amount);
        c4Token.transfer(msg.sender, amount);

        emit StakeCleared(msg.sender);
        emit Withdrawn(msg.sender, amount, amount, block.timestamp);
    }

    // ── Views ─────────────────────────────────────────────────

    /// @notice Get the stake record for any address
    /// @param staker  Address to query
    /// @return amount   C4Token currently staked by this address
    /// @return stakedAt Timestamp of their most recent stake action
    function getStake(address staker)
        external
        view
        returns (uint256 amount, uint256 stakedAt)
    {
        StakeInfo storage s = stakes[staker];
        return (s.amount, s.stakedAt);
    }

    /// @notice Check whether an address currently has an active stake
    /// @param staker Address to check
    /// @return True if the address has tokens staked
    function isStaking(address staker) external view returns (bool) {
        return stakes[staker].amount > 0;
    }

    /// @notice Get a full snapshot of the staking system
    /// @return _totalStaked     Total C4Token held in this contract
    /// @return _totalXReward    Total C4Reward in circulation (should always equal totalStaked)
    /// @return _xTokenAddress   Address of the C4Token contract
    /// @return _xRewardAddress  Address of the C4Reward contract
    function getSystemState() external view returns (
        uint256 _totalStaked,
        uint256 _totalXReward,
        address _xTokenAddress,
        address _xRewardAddress
    ) {
        return (
            totalStaked,
            c4Reward.totalSupply(),
            address(c4Token),
            address(c4Reward)
        );
    }
}
