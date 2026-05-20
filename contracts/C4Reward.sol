// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

// ================================================================
//  C4Reward — The receipt token minted on stake, burned on withdrawal
//
//  Key design properties:
//    • Only the staking contract (set as `minter`) can mint or burn
//    • Transfers work normally — users can hold and move C4Reward freely
//    • Supply always equals total amount currently staked in the system
//    • Minter can only be set once — prevents ownership exploit
// ================================================================

/// @notice Thrown when caller is not the designated minter
error C4Reward__NotMinter();

/// @notice Thrown when minter has already been set and cannot be changed
error C4Reward__MinterAlreadySet();

/// @notice Thrown when a zero address is provided
error C4Reward__ZeroAddress();

/// @notice Thrown when a zero amount is provided
error C4Reward__ZeroAmount();

/// @notice Thrown when burn amount exceeds the target's balance
error C4Reward__BurnExceedsBalance();

/// @notice Thrown when transfer amount exceeds sender balance
error C4Reward__InsufficientBalance();

/// @notice Thrown when transferFrom amount exceeds allowance
error C4Reward__InsufficientAllowance();

/// @title C4Reward
/// @notice Receipt token issued 1:1 when a user stakes C4Token.
///         Must be returned (burned) to unlock staked C4Token.
/// @dev Mint and burn are exclusively controlled by the staking contract.
///      The minter address is set once after the staking contract is deployed.
contract C4Reward {
    // ── Constants ─────────────────────────────────────────────
    /// @notice Represents unlimited allowance
    uint256 private constant MAX_UINT256 = type(uint256).max;

    // ── State ─────────────────────────────────────────────────

    /// @notice Full token name
    string public name;

    /// @notice Short ticker symbol
    string public symbol;

    /// @notice Decimal precision — matches C4Token decimals
    uint8 public decimals;

    /// @notice Total C4Reward tokens in existence
    ///         Always equals total C4Token currently staked
    uint256 public totalSupply;

    /// @notice The contract owner (deployer) — only used to set the minter once
    address public owner;

    /// @notice The only address allowed to mint and burn C4Reward
    ///         Set to the StakingContract address after deployment
    address public minter;

    /// @notice Whether the minter has been set yet
    bool public minterSet;

    /// @notice Token balance per wallet
    mapping(address => uint256) public balanceOf;

    /// @notice Spending allowances — owner => spender => amount
    mapping(address => mapping(address => uint256)) public allowance;

    // ── Events ────────────────────────────────────────────────

    /// @notice Emitted on every token movement including mint (from=0) and burn (to=0)
    event Transfer(address indexed from, address indexed to, uint256 value);

    /// @notice Emitted when a spending approval is set
    event Approval(
        address indexed owner,
        address indexed spender,
        uint256 value
    );

    /// @notice Emitted when the minter address is assigned
    event MinterSet(address indexed minter);

    // ── Modifiers ─────────────────────────────────────────────

    modifier onlyOwner() {
        require(msg.sender == owner, "C4Reward: caller is not owner");
        _;
    }

    modifier onlyMinter() {
        if (msg.sender != minter) revert C4Reward__NotMinter();
        _;
    }

    // ── Constructor ───────────────────────────────────────────

    /// @notice Deploy C4Reward with zero initial supply.
    ///         All tokens are minted by the staking contract — never here.
    /// @param _name      Token name e.g. "C4Reward"
    /// @param _symbol    Token symbol e.g. "CRW"
    /// @param _decimals  Must match C4Token decimals to preserve 1:1 ratio
    constructor(string memory _name, string memory _symbol, uint8 _decimals) {
        name = _name;
        symbol = _symbol;
        decimals = _decimals;
        owner = msg.sender;
        // totalSupply starts at 0 — minting only happens through staking
    }

    // ── Owner: Set Minter ─────────────────────────────────────

    /// @notice Assign the staking contract as the sole minter/burner.
    ///         Can only be called once — prevents the minter from ever being changed.
    /// @param _minter  Address of the deployed StakingContract
    function setMinter(address _minter) external onlyOwner {
        if (minterSet) revert C4Reward__MinterAlreadySet();
        if (_minter == address(0)) revert C4Reward__ZeroAddress();

        minter = _minter;
        minterSet = true;

        emit MinterSet(_minter);
    }

    // ── Minter-Only: Mint & Burn ──────────────────────────────

    /// @notice Mint C4Reward tokens to a staker.
    ///         Called by StakingContract immediately when a user stakes.
    /// @param to     The staker's wallet address
    /// @param amount Amount to mint — must equal the staked C4Token amount
    function mint(address to, uint256 amount) external onlyMinter {
        if (to == address(0)) revert C4Reward__ZeroAddress();
        if (amount == 0) revert C4Reward__ZeroAmount();

        totalSupply += amount;
        balanceOf[to] += amount;

        emit Transfer(address(0), to, amount);
    }

    /// @notice Burn C4Reward tokens from a staker on withdrawal.
    ///         Called by StakingContract — no user approval needed
    ///         because the minter is trusted to burn only what it minted.
    /// @param from   The staker's wallet address
    /// @param amount Amount to burn — must equal the withdrawn C4Token amount
    function burn(address from, uint256 amount) external onlyMinter {
        if (from == address(0)) revert C4Reward__ZeroAddress();
        if (amount == 0) revert C4Reward__ZeroAmount();
        if (balanceOf[from] < amount) revert C4Reward__BurnExceedsBalance();

        balanceOf[from] -= amount;
        totalSupply -= amount;

        emit Transfer(from, address(0), amount);
    }

    // ── ERC20 Core ────────────────────────────────────────────

    /// @notice Transfer C4Reward tokens to another address
    /// @param to     Recipient
    /// @param value  Amount to send
    /// @return success True if completed
    function transfer(
        address to,
        uint256 value
    ) external returns (bool success) {
        if (to == address(0)) revert C4Reward__ZeroAddress();
        if (balanceOf[msg.sender] < value)
            revert C4Reward__InsufficientBalance();

        balanceOf[msg.sender] -= value;
        balanceOf[to] += value;

        emit Transfer(msg.sender, to, value);
        return true;
    }

    /// @notice Approve a spender to use your C4Reward tokens
    /// @param spender  Address to approve
    /// @param value    Amount they may spend
    /// @return success True if recorded
    function approve(
        address spender,
        uint256 value
    ) external returns (bool success) {
        if (spender == address(0)) revert C4Reward__ZeroAddress();

        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    /// @notice Transfer C4Reward using an allowance
    /// @param from   Source address
    /// @param to     Destination address
    /// @param value  Amount to transfer
    /// @return success True if completed
    function transferFrom(
        address from,
        address to,
        uint256 value
    ) external returns (bool success) {
        if (to == address(0)) revert C4Reward__ZeroAddress();
        if (balanceOf[from] < value) revert C4Reward__InsufficientBalance();

        uint256 currentAllowance = allowance[from][msg.sender];
        if (currentAllowance < value) revert C4Reward__InsufficientAllowance();

        if (currentAllowance < MAX_UINT256) {
            allowance[from][msg.sender] -= value;
        }

        balanceOf[from] -= value;
        balanceOf[to] += value;

        emit Transfer(from, to, value);
        return true;
    }
}
