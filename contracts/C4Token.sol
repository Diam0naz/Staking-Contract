// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

// ================================================================
//  C4Token — The token users stake
//  Standard ERC20 with a fixed initial supply minted to deployer.
//  Owner can mint more for testing purposes.
// ================================================================

/// @notice Thrown when an account has insufficient token balance
error C4Token__InsufficientBalance();

/// @notice Thrown when a spender exceeds their approved allowance
error C4Token__InsufficientAllowance();

/// @notice Thrown when a zero address is used where it is not allowed
error C4Token__ZeroAddress();

/// @notice Thrown when a zero amount is passed where it is not allowed
error C4Token__ZeroAmount();

/// @title C4Token
/// @notice The principal token that users deposit into the staking contract
/// @dev Standard ERC20 — stake this to receive C4Reward tokens
contract C4Token {

    // ── Constants ─────────────────────────────────────────────
    /// @notice Max uint256 used to represent an unlimited allowance
    uint256 private constant MAX_UINT256 = type(uint256).max;

    // ── State ─────────────────────────────────────────────────

    /// @notice Full name of the token
    string public name;

    /// @notice Short ticker symbol
    string public symbol;

    /// @notice Decimal precision (18 standard)
    uint8 public decimals;

    /// @notice Total tokens in circulation
    uint256 public totalSupply;

    /// @notice Address that deployed this contract
    address public owner;

    /// @notice Token balance per wallet
    mapping(address => uint256) public balanceOf;

    /// @notice Approved spending allowances — owner => spender => amount
    mapping(address => mapping(address => uint256)) public allowance;

    // ── Events ────────────────────────────────────────────────

    /// @notice Emitted on every token transfer including mint and burn
    event Transfer(address indexed from, address indexed to, uint256 value);

    /// @notice Emitted when an owner approves a spender
    event Approval(address indexed owner, address indexed spender, uint256 value);

    // ── Modifiers ─────────────────────────────────────────────

    modifier onlyOwner() {
        require(msg.sender == owner, "C4Token: caller is not owner");
        _;
    }

    // ── Constructor ───────────────────────────────────────────

    /// @notice Deploy C4Token and mint the full initial supply to the deployer
    /// @param _name          Token name e.g. "C4Token"
    /// @param _symbol        Token symbol e.g. "CTK"
    /// @param _decimals      Decimal places, standard is 18
    /// @param _initialSupply Tokens minted to deployer (in whole units, scaled internally)
    constructor(
        string memory _name,
        string memory _symbol,
        uint8         _decimals,
        uint256       _initialSupply
    ) {
        if (_initialSupply == 0) revert C4Token__ZeroAmount();

        name     = _name;
        symbol   = _symbol;
        decimals = _decimals;
        owner    = msg.sender;

        _mint(msg.sender, _initialSupply * (10 ** uint256(_decimals)));
    }

    // ── ERC20 Core ────────────────────────────────────────────

    /// @notice Transfer tokens to another address
    /// @param to     Recipient address
    /// @param value  Amount to transfer (in raw units)
    /// @return success True if transfer completed
    function transfer(address to, uint256 value) external returns (bool success) {
        if (to == address(0))          revert C4Token__ZeroAddress();
        if (value == 0)                revert C4Token__ZeroAmount();
        if (balanceOf[msg.sender] < value) revert C4Token__InsufficientBalance();

        balanceOf[msg.sender] -= value;
        balanceOf[to]         += value;

        emit Transfer(msg.sender, to, value);
        return true;
    }

    /// @notice Approve a spender to use tokens on your behalf
    /// @param spender  Address being granted permission
    /// @param value    Maximum amount they may spend
    /// @return success True if approval recorded
    function approve(address spender, uint256 value) external returns (bool success) {
        if (spender == address(0)) revert C4Token__ZeroAddress();

        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    /// @notice Transfer tokens from one address to another using an allowance
    /// @param from   Address to deduct from
    /// @param to     Recipient address
    /// @param value  Amount to transfer
    /// @return success True if transfer completed
    function transferFrom(
        address from,
        address to,
        uint256 value
    ) external returns (bool success) {
        if (to == address(0))           revert C4Token__ZeroAddress();
        if (value == 0)                 revert C4Token__ZeroAmount();
        if (balanceOf[from] < value)    revert C4Token__InsufficientBalance();

        uint256 currentAllowance = allowance[from][msg.sender];
        if (currentAllowance < value)   revert C4Token__InsufficientAllowance();

        if (currentAllowance < MAX_UINT256) {
            allowance[from][msg.sender] -= value;
        }

        balanceOf[from] -= value;
        balanceOf[to]   += value;

        emit Transfer(from, to, value);
        return true;
    }

    // ── Owner Functions ───────────────────────────────────────

    /// @notice Mint additional tokens to an address (owner only)
    /// @dev Useful for testing and funding new users
    /// @param to     Address to receive minted tokens
    /// @param amount Amount to mint in raw units
    function mint(address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert C4Token__ZeroAddress();
        if (amount == 0)      revert C4Token__ZeroAmount();
        _mint(to, amount);
    }

    // ── Internal ──────────────────────────────────────────────

    /// @dev Create new tokens and assign them to `to`
    function _mint(address to, uint256 amount) internal {
        totalSupply    += amount;
        balanceOf[to]  += amount;
        emit Transfer(address(0), to, amount);
    }
}
