import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

export default buildModule("StakingContractModule", (m) => {
  // 1. Deploy C4Token (no constructor args needed if using defaults)
  const c4Token = m.contract("C4Token", ["C4Token", "CTK", 18, 1_000_000]);

  // 2. Deploy C4Reward (no initial supply — minting handled by staking contract)
  const c4Reward = m.contract("C4Reward", ["C4Reward", "CRW", 18]);

  // 3. Deploy StakingContract passing both token addresses
  const stakingContract = m.contract("StakingContract", [c4Token, c4Reward]);

  // 4. Call setMinter on C4Reward, passing the staking contract address
  m.call(c4Reward, "setMinter", [stakingContract]);

  return { c4Token, c4Reward, stakingContract };
});
