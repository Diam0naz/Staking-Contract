import { expect } from "chai";
import { network } from "hardhat";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/types";
import type { C4Token, C4Reward, StakingContract } from "../types/ethers-contracts/index.js";

const { ethers } = await network.create();

// ================================================================
//  Staking System — Full Test Suite (ethers.js + Hardhat)
//  Covers: C4Token, C4Reward, StakingContract
// ================================================================

describe("Staking System", () => {

  // ── Signers ───────────────────────────────────────────────────
  let owner:   HardhatEthersSigner;
  let alice:   HardhatEthersSigner;
  let bob:     HardhatEthersSigner;
  let stranger: HardhatEthersSigner;

  // ── Contracts ─────────────────────────────────────────────────
  let c4Token:          C4Token;
  let c4Reward:         C4Reward;
  let stakingContract: StakingContract;

  // ── Constants ─────────────────────────────────────────────────
  const INITIAL_SUPPLY  = ethers.parseUnits("1000000", 18);  // 1,000,000 CTK
  const STAKE_AMOUNT    = ethers.parseUnits("1000", 18);     // 1,000 CTK
  const HALF_STAKE      = ethers.parseUnits("500", 18);      // 500 CTK

  // ── Deploy helper — reused in every beforeEach ─────────────────
  async function deployAll() {
    [owner, alice, bob, stranger] = await ethers.getSigners();

    const XTokenFactory   = await ethers.getContractFactory("C4Token");
    const XRewardFactory  = await ethers.getContractFactory("C4Reward");
    const StakingFactory  = await ethers.getContractFactory("StakingContract");

    c4Token = await XTokenFactory.deploy("C4Token", "CTK", 18, 1_000_000);
    await c4Token.waitForDeployment();

    c4Reward = await XRewardFactory.deploy("C4Reward", "CRW", 18);
    await c4Reward.waitForDeployment();

    stakingContract = await StakingFactory.deploy(
      await c4Token.getAddress(),
      await c4Reward.getAddress()
    );
    await stakingContract.waitForDeployment();

    // Wire staking contract as the sole minter on C4Reward
    await c4Reward.connect(owner).setMinter(await stakingContract.getAddress());

    // Fund alice and bob with C4Token for testing
    await c4Token.connect(owner).mint(alice.address, STAKE_AMOUNT * 10n);
    await c4Token.connect(owner).mint(bob.address,   STAKE_AMOUNT * 10n);
  }

  beforeEach(async () => {
    await deployAll();
  });


  // ================================================================
  //  1. C4Token
  // ================================================================

  describe("C4Token", () => {

    describe("Deployment", () => {

      it("sets the correct name, symbol and decimals", async () => {
        expect(await c4Token.name()).to.equal("C4Token");
        expect(await c4Token.symbol()).to.equal("CTK");
        expect(await c4Token.decimals()).to.equal(18);
      });

      it("mints the initial supply to the deployer", async () => {
        const deployerBalance = await c4Token.balanceOf(owner.address);
        // owner has initial supply minus what was minted to alice and bob
        expect(deployerBalance).to.be.gt(0n);
      });

      it("sets the deployer as owner", async () => {
        expect(await c4Token.owner()).to.equal(owner.address);
      });

      it("reverts on zero initial supply", async () => {
        const Factory = await ethers.getContractFactory("C4Token");
        await expect(
          Factory.deploy("Bad", "BAD", 18, 0)
        ).to.be.revertedWithCustomError(c4Token, "C4Token__ZeroAmount");
      });

    });

    describe("transfer", () => {

      it("moves tokens between accounts", async () => {
        const amount = ethers.parseUnits("100", 18);
        await c4Token.connect(alice).transfer(bob.address, amount);

        expect(await c4Token.balanceOf(bob.address))
          .to.equal(STAKE_AMOUNT * 10n + amount);
        expect(await c4Token.balanceOf(alice.address))
          .to.equal(STAKE_AMOUNT * 10n - amount);
      });

      it("emits Transfer event", async () => {
        const amount = ethers.parseUnits("100", 18);
        await expect(c4Token.connect(alice).transfer(bob.address, amount))
          .to.emit(c4Token, "Transfer")
          .withArgs(alice.address, bob.address, amount);
      });

      it("reverts with C4Token__InsufficientBalance", async () => {
        const tooMuch = STAKE_AMOUNT * 10n + 1n;
        await expect(
          c4Token.connect(alice).transfer(bob.address, tooMuch)
        ).to.be.revertedWithCustomError(c4Token, "C4Token__InsufficientBalance");
      });

      it("reverts to zero address", async () => {
        await expect(
          c4Token.connect(alice).transfer(ethers.ZeroAddress, 100n)
        ).to.be.revertedWithCustomError(c4Token, "C4Token__ZeroAddress");
      });

      it("reverts on zero amount", async () => {
        await expect(
          c4Token.connect(alice).transfer(bob.address, 0n)
        ).to.be.revertedWithCustomError(c4Token, "C4Token__ZeroAmount");
      });

    });

    describe("approve + transferFrom", () => {

      it("sets allowance correctly", async () => {
        const amount = ethers.parseUnits("500", 18);
        await c4Token.connect(alice).approve(bob.address, amount);
        expect(await c4Token.allowance(alice.address, bob.address))
          .to.equal(amount);
      });

      it("emits Approval event", async () => {
        const amount = ethers.parseUnits("500", 18);
        await expect(c4Token.connect(alice).approve(bob.address, amount))
          .to.emit(c4Token, "Approval")
          .withArgs(alice.address, bob.address, amount);
      });

      it("transferFrom moves tokens using allowance", async () => {
        const amount = ethers.parseUnits("200", 18);
        await c4Token.connect(alice).approve(bob.address, amount);
        await c4Token.connect(bob).transferFrom(alice.address, stranger.address, amount);

        expect(await c4Token.balanceOf(stranger.address)).to.equal(amount);
        expect(await c4Token.allowance(alice.address, bob.address)).to.equal(0n);
      });

      it("reverts transferFrom with insufficient allowance", async () => {
        const approved  = ethers.parseUnits("100", 18);
        const requested = ethers.parseUnits("200", 18);
        await c4Token.connect(alice).approve(bob.address, approved);

        await expect(
          c4Token.connect(bob).transferFrom(alice.address, stranger.address, requested)
        ).to.be.revertedWithCustomError(c4Token, "C4Token__InsufficientAllowance");
      });

      it("does not reduce allowance when set to MAX_UINT256", async () => {
        const max = ethers.MaxUint256;
        await c4Token.connect(alice).approve(bob.address, max);

        const amount = ethers.parseUnits("100", 18);
        await c4Token.connect(bob).transferFrom(alice.address, stranger.address, amount);

        expect(await c4Token.allowance(alice.address, bob.address)).to.equal(max);
      });

    });

    describe("mint", () => {

      it("owner can mint tokens to any address", async () => {
        const mintAmount = ethers.parseUnits("5000", 18);
        await c4Token.connect(owner).mint(stranger.address, mintAmount);
        expect(await c4Token.balanceOf(stranger.address)).to.equal(mintAmount);
      });

      it("reverts when non-owner tries to mint", async () => {
        await expect(
          c4Token.connect(alice).mint(alice.address, 100n)
        ).to.be.revertedWith("C4Token: caller is not owner");
      });

      it("reverts on mint to zero address", async () => {
        await expect(
          c4Token.connect(owner).mint(ethers.ZeroAddress, 100n)
        ).to.be.revertedWithCustomError(c4Token, "C4Token__ZeroAddress");
      });

      it("reverts on zero mint amount", async () => {
        await expect(
          c4Token.connect(owner).mint(alice.address, 0n)
        ).to.be.revertedWithCustomError(c4Token, "C4Token__ZeroAmount");
      });

      it("increases totalSupply correctly", async () => {
        const supplyBefore = await c4Token.totalSupply();
        const mintAmount   = ethers.parseUnits("1000", 18);
        await c4Token.connect(owner).mint(alice.address, mintAmount);
        expect(await c4Token.totalSupply()).to.equal(supplyBefore + mintAmount);
      });

    });

  });


  // ================================================================
  //  2. C4Reward
  // ================================================================

  describe("C4Reward", () => {

    describe("Deployment", () => {

      it("starts with zero total supply", async () => {
        // Fresh deploy before setMinter — supply starts at 0
        const Factory = await ethers.getContractFactory("C4Reward");
        const fresh   = await Factory.deploy("C4Reward", "CRW", 18);
        expect(await fresh.totalSupply()).to.equal(0n);
      });

      it("sets name, symbol, decimals correctly", async () => {
        expect(await c4Reward.name()).to.equal("C4Reward");
        expect(await c4Reward.symbol()).to.equal("CRW");
        expect(await c4Reward.decimals()).to.equal(18);
      });

      it("minterSet is false before setMinter is called", async () => {
        const Factory = await ethers.getContractFactory("C4Reward");
        const fresh   = await Factory.deploy("C4Reward", "CRW", 18);
        expect(await fresh.minterSet()).to.be.false;
      });

    });

    describe("setMinter", () => {

      it("sets the minter and flips minterSet to true", async () => {
        expect(await c4Reward.minter()).to.equal(
          await stakingContract.getAddress()
        );
        expect(await c4Reward.minterSet()).to.be.true;
      });

      it("reverts if setMinter is called a second time", async () => {
        await expect(
          c4Reward.connect(owner).setMinter(stranger.address)
        ).to.be.revertedWithCustomError(c4Reward, "C4Reward__MinterAlreadySet");
      });

      it("reverts if non-owner calls setMinter", async () => {
        const Factory = await ethers.getContractFactory("C4Reward");
        const fresh   = await Factory.deploy("C4Reward", "CRW", 18);

        await expect(
          fresh.connect(alice).setMinter(alice.address)
        ).to.be.revertedWith("C4Reward: caller is not owner");
      });

      it("reverts on zero address minter", async () => {
        const Factory = await ethers.getContractFactory("C4Reward");
        const fresh   = await Factory.deploy("C4Reward", "CRW", 18);

        await expect(
          fresh.connect(owner).setMinter(ethers.ZeroAddress)
        ).to.be.revertedWithCustomError(fresh, "C4Reward__ZeroAddress");
      });

      it("emits MinterSet event", async () => {
        const Factory = await ethers.getContractFactory("C4Reward");
        const fresh   = await Factory.deploy("C4Reward", "CRW", 18);

        await expect(fresh.connect(owner).setMinter(alice.address))
          .to.emit(fresh, "MinterSet")
          .withArgs(alice.address);
      });

    });

    describe("mint (minter only)", () => {

      it("reverts when non-minter tries to mint", async () => {
        await expect(
          c4Reward.connect(alice).mint(alice.address, 100n)
        ).to.be.revertedWithCustomError(c4Reward, "C4Reward__NotMinter");
      });

      it("reverts when owner (not minter) tries to mint", async () => {
        await expect(
          c4Reward.connect(owner).mint(alice.address, 100n)
        ).to.be.revertedWithCustomError(c4Reward, "C4Reward__NotMinter");
      });

    });

    describe("burn (minter only)", () => {

      it("reverts when non-minter tries to burn", async () => {
        // First stake to give alice some C4Reward
        await c4Token.connect(alice).approve(
          await stakingContract.getAddress(), STAKE_AMOUNT
        );
        await stakingContract.connect(alice).stake(STAKE_AMOUNT);

        await expect(
          c4Reward.connect(alice).burn(alice.address, STAKE_AMOUNT)
        ).to.be.revertedWithCustomError(c4Reward, "C4Reward__NotMinter");
      });

      it("reverts when burn amount exceeds balance", async () => {
        // Give alice C4Reward by staking
        await c4Token.connect(alice).approve(
          await stakingContract.getAddress(), STAKE_AMOUNT
        );
        await stakingContract.connect(alice).stake(STAKE_AMOUNT);

        // Try to burn more than she holds — called by staking contract indirectly
        // We test this path via withdraw() exceeding stake
        await expect(
          stakingContract.connect(alice).withdraw(STAKE_AMOUNT + 1n)
        ).to.be.revertedWithCustomError(stakingContract, "Staking__WithdrawExceedsStake");
      });

    });

    describe("ERC20 transfers", () => {

      beforeEach(async () => {
        // Stake to give alice some C4Reward
        await c4Token.connect(alice).approve(
          await stakingContract.getAddress(), STAKE_AMOUNT
        );
        await stakingContract.connect(alice).stake(STAKE_AMOUNT);
      });

      it("alice can transfer C4Reward to bob", async () => {
        const amount = ethers.parseUnits("100", 18);
        await c4Reward.connect(alice).transfer(bob.address, amount);

        expect(await c4Reward.balanceOf(bob.address)).to.equal(amount);
        expect(await c4Reward.balanceOf(alice.address))
          .to.equal(STAKE_AMOUNT - amount);
      });

      it("reverts transfer with insufficient balance", async () => {
        await expect(
          c4Reward.connect(alice).transfer(bob.address, STAKE_AMOUNT + 1n)
        ).to.be.revertedWithCustomError(c4Reward, "C4Reward__InsufficientBalance");
      });

    });

  });


  // ================================================================
  //  3. StakingContract — Deployment
  // ================================================================

  describe("StakingContract — Deployment", () => {

    it("stores the correct c4Token address", async () => {
      expect(await stakingContract.c4Token())
        .to.equal(await c4Token.getAddress());
    });

    it("stores the correct c4Reward address", async () => {
      expect(await stakingContract.c4Reward())
        .to.equal(await c4Reward.getAddress());
    });

    it("initialises totalStaked to zero", async () => {
      expect(await stakingContract.totalStaked()).to.equal(0n);
    });

    it("reverts if c4Token address is zero", async () => {
      const Factory = await ethers.getContractFactory("StakingContract");
      await expect(
        Factory.deploy(ethers.ZeroAddress, await c4Reward.getAddress())
      ).to.be.revertedWithCustomError(stakingContract, "Staking__ZeroAddress");
    });

  });


  // ================================================================
  //  4. StakingContract — stake()
  // ================================================================

  describe("StakingContract — stake()", () => {

    beforeEach(async () => {
      // Alice approves staking contract before each test
      await c4Token.connect(alice).approve(
        await stakingContract.getAddress(),
        STAKE_AMOUNT * 10n
      );
    });

    it("transfers C4Token from staker to contract", async () => {
      const balanceBefore = await c4Token.balanceOf(alice.address);
      await stakingContract.connect(alice).stake(STAKE_AMOUNT);

      expect(await c4Token.balanceOf(alice.address))
        .to.equal(balanceBefore - STAKE_AMOUNT);
      expect(await c4Token.balanceOf(await stakingContract.getAddress()))
        .to.equal(STAKE_AMOUNT);
    });

    it("mints C4Reward 1:1 to the staker immediately", async () => {
      await stakingContract.connect(alice).stake(STAKE_AMOUNT);
      expect(await c4Reward.balanceOf(alice.address)).to.equal(STAKE_AMOUNT);
    });

    it("updates the staker's stake record", async () => {
      await stakingContract.connect(alice).stake(STAKE_AMOUNT);
      const [amount] = await stakingContract.getStake(alice.address);
      expect(amount).to.equal(STAKE_AMOUNT);
    });

    it("increments totalStaked", async () => {
      await stakingContract.connect(alice).stake(STAKE_AMOUNT);
      expect(await stakingContract.totalStaked()).to.equal(STAKE_AMOUNT);
    });

    it("allows staking in multiple separate calls — amounts accumulate", async () => {
      await stakingContract.connect(alice).stake(HALF_STAKE);
      await stakingContract.connect(alice).stake(HALF_STAKE);

      const [amount] = await stakingContract.getStake(alice.address);
      expect(amount).to.equal(STAKE_AMOUNT);
      expect(await c4Reward.balanceOf(alice.address)).to.equal(STAKE_AMOUNT);
    });

    it("multiple stakers work independently", async () => {
      await c4Token.connect(bob).approve(
        await stakingContract.getAddress(), STAKE_AMOUNT
      );

      await stakingContract.connect(alice).stake(STAKE_AMOUNT);
      await stakingContract.connect(bob).stake(STAKE_AMOUNT);

      const [aliceAmount] = await stakingContract.getStake(alice.address);
      const [bobAmount]   = await stakingContract.getStake(bob.address);

      expect(aliceAmount).to.equal(STAKE_AMOUNT);
      expect(bobAmount).to.equal(STAKE_AMOUNT);
      expect(await stakingContract.totalStaked()).to.equal(STAKE_AMOUNT * 2n);
    });

    it("emits Staked event with correct args", async () => {
      await expect(stakingContract.connect(alice).stake(STAKE_AMOUNT))
        .to.emit(stakingContract, "Staked")
        .withArgs(
          alice.address,
          STAKE_AMOUNT,
          STAKE_AMOUNT,
          (timestamp: bigint) => timestamp > 0n
        );
    });

    it("reverts on zero stake amount", async () => {
      await expect(
        stakingContract.connect(alice).stake(0n)
      ).to.be.revertedWithCustomError(stakingContract, "Staking__ZeroAmount");
    });

    it("reverts if staker has not approved the contract", async () => {
      // stranger never approved
      await expect(
        stakingContract.connect(stranger).stake(STAKE_AMOUNT)
      ).to.revert(ethers); // C4Token__InsufficientAllowance
    });

    it("C4Reward totalSupply equals totalStaked after multiple stakes", async () => {
      await c4Token.connect(bob).approve(
        await stakingContract.getAddress(), STAKE_AMOUNT
      );
      await stakingContract.connect(alice).stake(STAKE_AMOUNT);
      await stakingContract.connect(bob).stake(STAKE_AMOUNT);

      expect(await c4Reward.totalSupply())
        .to.equal(await stakingContract.totalStaked());
    });

    it("records the correct stakedAt timestamp", async () => {
      await stakingContract.connect(alice).stake(STAKE_AMOUNT);
      const [, stakedAt] = await stakingContract.getStake(alice.address);
      const block = await ethers.provider.getBlock("latest");
      expect(stakedAt).to.equal(BigInt(block!.timestamp));
    });

  });


  // ================================================================
  //  5. StakingContract — withdraw()
  // ================================================================

  describe("StakingContract — withdraw()", () => {

    // Stake before each withdraw test
    beforeEach(async () => {
      await c4Token.connect(alice).approve(
        await stakingContract.getAddress(), STAKE_AMOUNT
      );
      await stakingContract.connect(alice).stake(STAKE_AMOUNT);
    });

    it("returns C4Token to the staker", async () => {
      const balanceBefore = await c4Token.balanceOf(alice.address);
      await stakingContract.connect(alice).withdraw(STAKE_AMOUNT);

      expect(await c4Token.balanceOf(alice.address))
        .to.equal(balanceBefore + STAKE_AMOUNT);
    });

    it("burns C4Reward 1:1 from the staker", async () => {
      await stakingContract.connect(alice).withdraw(STAKE_AMOUNT);
      expect(await c4Reward.balanceOf(alice.address)).to.equal(0n);
    });

    it("decrements totalStaked", async () => {
      await stakingContract.connect(alice).withdraw(STAKE_AMOUNT);
      expect(await stakingContract.totalStaked()).to.equal(0n);
    });

    it("clears stake record on full withdrawal", async () => {
      await stakingContract.connect(alice).withdraw(STAKE_AMOUNT);
      const [amount] = await stakingContract.getStake(alice.address);
      expect(amount).to.equal(0n);
    });

    it("supports partial withdrawal — correct amounts remain", async () => {
      await stakingContract.connect(alice).withdraw(HALF_STAKE);

      // Half C4Token returned
      expect(await c4Token.balanceOf(await stakingContract.getAddress()))
        .to.equal(HALF_STAKE);

      // Half C4Reward burned — half remains
      expect(await c4Reward.balanceOf(alice.address)).to.equal(HALF_STAKE);

      // Stake record updated
      const [amount] = await stakingContract.getStake(alice.address);
      expect(amount).to.equal(HALF_STAKE);
    });

    it("emits Withdrawn event with correct args", async () => {
      await expect(stakingContract.connect(alice).withdraw(STAKE_AMOUNT))
        .to.emit(stakingContract, "Withdrawn")
        .withArgs(
          alice.address,
          STAKE_AMOUNT,
          STAKE_AMOUNT,
          (timestamp: bigint) => timestamp > 0n
        );
    });

    it("emits StakeCleared on full withdrawal", async () => {
      await expect(stakingContract.connect(alice).withdraw(STAKE_AMOUNT))
        .to.emit(stakingContract, "StakeCleared")
        .withArgs(alice.address);
    });

    it("does NOT emit StakeCleared on partial withdrawal", async () => {
      await expect(stakingContract.connect(alice).withdraw(HALF_STAKE))
        .to.not.emit(stakingContract, "StakeCleared");
    });

    it("reverts on zero withdraw amount", async () => {
      await expect(
        stakingContract.connect(alice).withdraw(0n)
      ).to.be.revertedWithCustomError(stakingContract, "Staking__ZeroAmount");
    });

    it("reverts when withdrawing more than staked", async () => {
      await expect(
        stakingContract.connect(alice).withdraw(STAKE_AMOUNT + 1n)
      ).to.be.revertedWithCustomError(
        stakingContract, "Staking__WithdrawExceedsStake"
      );
    });

    it("reverts when staker transferred their C4Reward away", async () => {
      // Alice sends her C4Reward to bob — she can no longer withdraw
      await c4Reward.connect(alice).transfer(bob.address, STAKE_AMOUNT);

      await expect(
        stakingContract.connect(alice).withdraw(STAKE_AMOUNT)
      ).to.be.revertedWithCustomError(
        stakingContract, "Staking__InsufficientXReward"
      );
    });

    it("reverts when stranger tries to withdraw with no stake", async () => {
      await expect(
        stakingContract.connect(stranger).withdraw(STAKE_AMOUNT)
      ).to.be.revertedWithCustomError(
        stakingContract, "Staking__WithdrawExceedsStake"
      );
    });

    it("C4Reward totalSupply equals totalStaked after partial withdraw", async () => {
      await stakingContract.connect(alice).withdraw(HALF_STAKE);

      expect(await c4Reward.totalSupply())
        .to.equal(await stakingContract.totalStaked());
    });

    it("C4Reward totalSupply is zero after full withdrawal", async () => {
      await stakingContract.connect(alice).withdraw(STAKE_AMOUNT);
      expect(await c4Reward.totalSupply()).to.equal(0n);
    });

  });


  // ================================================================
  //  6. StakingContract — withdrawAll()
  // ================================================================

  describe("StakingContract — withdrawAll()", () => {

    beforeEach(async () => {
      await c4Token.connect(alice).approve(
        await stakingContract.getAddress(), STAKE_AMOUNT
      );
      await stakingContract.connect(alice).stake(STAKE_AMOUNT);
    });

    it("returns all staked C4Token to the staker", async () => {
      const balanceBefore = await c4Token.balanceOf(alice.address);
      await stakingContract.connect(alice).withdrawAll();
      expect(await c4Token.balanceOf(alice.address))
        .to.equal(balanceBefore + STAKE_AMOUNT);
    });

    it("burns all C4Reward", async () => {
      await stakingContract.connect(alice).withdrawAll();
      expect(await c4Reward.balanceOf(alice.address)).to.equal(0n);
    });

    it("clears stake record completely", async () => {
      await stakingContract.connect(alice).withdrawAll();
      const [amount] = await stakingContract.getStake(alice.address);
      expect(amount).to.equal(0n);
    });

    it("emits StakeCleared and Withdrawn", async () => {
      const tx = stakingContract.connect(alice).withdrawAll();
      await expect(tx).to.emit(stakingContract, "StakeCleared").withArgs(alice.address);
      await expect(tx).to.emit(stakingContract, "Withdrawn");
    });

    it("reverts if caller has no active stake", async () => {
      await expect(
        stakingContract.connect(stranger).withdrawAll()
      ).to.be.revertedWithCustomError(stakingContract, "Staking__ZeroAmount");
    });

    it("reverts if C4Reward was transferred away", async () => {
      await c4Reward.connect(alice).transfer(bob.address, STAKE_AMOUNT);

      await expect(
        stakingContract.connect(alice).withdrawAll()
      ).to.be.revertedWithCustomError(
        stakingContract, "Staking__InsufficientXReward"
      );
    });

  });


  // ================================================================
  //  7. StakingContract — View Functions
  // ================================================================

  describe("StakingContract — Views", () => {

    beforeEach(async () => {
      await c4Token.connect(alice).approve(
        await stakingContract.getAddress(), STAKE_AMOUNT
      );
      await stakingContract.connect(alice).stake(STAKE_AMOUNT);
    });

    it("getStake returns correct amount and timestamp", async () => {
      const [amount, stakedAt] = await stakingContract.getStake(alice.address);
      expect(amount).to.equal(STAKE_AMOUNT);
      expect(stakedAt).to.be.gt(0n);
    });

    it("getStake returns zeros for non-staker", async () => {
      const [amount, stakedAt] = await stakingContract.getStake(stranger.address);
      expect(amount).to.equal(0n);
      expect(stakedAt).to.equal(0n);
    });

    it("isStaking returns true for active staker", async () => {
      expect(await stakingContract.isStaking(alice.address)).to.be.true;
    });

    it("isStaking returns false for non-staker", async () => {
      expect(await stakingContract.isStaking(stranger.address)).to.be.false;
    });

    it("isStaking returns false after full withdrawal", async () => {
      await stakingContract.connect(alice).withdraw(STAKE_AMOUNT);
      expect(await stakingContract.isStaking(alice.address)).to.be.false;
    });

    it("getSystemState returns consistent values", async () => {
      const [totalStaked, totalXReward, xTokenAddr, xRewardAddr] =
        await stakingContract.getSystemState();

      expect(totalStaked).to.equal(STAKE_AMOUNT);
      expect(totalXReward).to.equal(STAKE_AMOUNT);           // invariant
      expect(xTokenAddr).to.equal(await c4Token.getAddress());
      expect(xRewardAddr).to.equal(await c4Reward.getAddress());
    });

    it("getSystemState invariant holds after partial withdraw", async () => {
      await stakingContract.connect(alice).withdraw(HALF_STAKE);

      const [totalStaked, totalXReward] =
        await stakingContract.getSystemState();

      // Core invariant: totalStaked always equals C4Reward totalSupply
      expect(totalStaked).to.equal(totalXReward);
    });

  });


  // ================================================================
  //  8. Full Lifecycle Integration
  // ================================================================

  describe("Full Lifecycle", () => {

    it("complete stake → partial withdraw → full withdraw cycle", async () => {
      // ── Stake ────────────────────────────────────────────────
      await c4Token.connect(alice).approve(
        await stakingContract.getAddress(), STAKE_AMOUNT
      );
      await stakingContract.connect(alice).stake(STAKE_AMOUNT);

      expect(await c4Reward.balanceOf(alice.address)).to.equal(STAKE_AMOUNT);
      expect(await stakingContract.totalStaked()).to.equal(STAKE_AMOUNT);

      // ── Partial withdraw ──────────────────────────────────────
      await stakingContract.connect(alice).withdraw(HALF_STAKE);

      expect(await c4Reward.balanceOf(alice.address)).to.equal(HALF_STAKE);
      expect(await stakingContract.totalStaked()).to.equal(HALF_STAKE);

      // ── Full withdraw ─────────────────────────────────────────
      await stakingContract.connect(alice).withdrawAll();

      expect(await c4Reward.balanceOf(alice.address)).to.equal(0n);
      expect(await stakingContract.totalStaked()).to.equal(0n);
      expect(await c4Reward.totalSupply()).to.equal(0n);
      expect(await stakingContract.isStaking(alice.address)).to.be.false;
    });

    it("stake again after full withdrawal works correctly", async () => {
      await c4Token.connect(alice).approve(
        await stakingContract.getAddress(), STAKE_AMOUNT * 2n
      );

      // First stake and full withdrawal
      await stakingContract.connect(alice).stake(STAKE_AMOUNT);
      await stakingContract.connect(alice).withdrawAll();

      // Stake again
      await stakingContract.connect(alice).stake(STAKE_AMOUNT);

      expect(await c4Reward.balanceOf(alice.address)).to.equal(STAKE_AMOUNT);
      expect(await stakingContract.isStaking(alice.address)).to.be.true;
    });

    it("invariant holds throughout a multi-user lifecycle", async () => {
      await c4Token.connect(alice).approve(
        await stakingContract.getAddress(), STAKE_AMOUNT
      );
      await c4Token.connect(bob).approve(
        await stakingContract.getAddress(), STAKE_AMOUNT
      );

      // Both stake
      await stakingContract.connect(alice).stake(STAKE_AMOUNT);
      await stakingContract.connect(bob).stake(STAKE_AMOUNT);
      let [ts, txr] = await stakingContract.getSystemState();
      expect(ts).to.equal(txr); // invariant

      // Alice withdraws half
      await stakingContract.connect(alice).withdraw(HALF_STAKE);
      [ts, txr] = await stakingContract.getSystemState();
      expect(ts).to.equal(txr); // invariant still holds

      // Bob withdraws all
      await stakingContract.connect(bob).withdrawAll();
      [ts, txr] = await stakingContract.getSystemState();
      expect(ts).to.equal(txr); // invariant still holds

      expect(ts).to.equal(HALF_STAKE); // only alice's remainder left
    });

  });

});