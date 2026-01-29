import { ethers } from 'ethers';
import { Config } from './config';
import { calculateExposure, PositionStatus } from './exposure';
import { UNISWAP_V3_NFT_POSITION_MANAGER_ABI, UNISWAP_V3_POOL_ABI, ERC20_ABI } from './abis';
import { getAmountsForLiquidity, tickToSqrtPriceX96 } from './utils';

const Q96 = BigInt(2 ** 96);

export interface V3RebalanceOptions {
  // Change range
  newTickLower?: number;
  newTickUpper?: number;
  
  // Increase liquidity
  increaseLiquidity?: boolean;
  amount0Desired?: bigint;
  amount1Desired?: bigint;
  amount0Min?: bigint;
  amount1Min?: bigint;
  
  // Decrease liquidity
  decreaseLiquidity?: boolean;
  liquidityAmount?: bigint; // Amount of liquidity to remove
  
  // Collect fees
  collectFees?: boolean;
}

export interface V3RebalancePlan {
  action: 'increase' | 'decrease' | 'changeRange' | 'collect' | 'collectAndChange';
  currentTickLower: number;
  currentTickUpper: number;
  newTickLower?: number;
  newTickUpper?: number;
  currentLiquidity: bigint;
  newLiquidity?: bigint;
  amount0Needed?: bigint;
  amount1Needed?: bigint;
  amount0Min?: bigint;
  amount1Min?: bigint;
  amount0ToReceive?: bigint;
  amount1ToReceive?: bigint;
  estimatedGas?: bigint;
  steps: string[];
}

/**
 * Create a rebalance plan for V3 position
 */
export async function createV3RebalancePlan(
  config: Config,
  yourAddress: string,
  options: V3RebalanceOptions,
  provider: ethers.Provider
): Promise<V3RebalancePlan | null> {
  if (!config.positionNFTId || !config.positionManager) {
    return null; // Only works for NFT positions
  }

  const positionManager = new ethers.Contract(
    config.positionManager,
    UNISWAP_V3_NFT_POSITION_MANAGER_ABI,
    provider
  );

  const poolContract = new ethers.Contract(
    config.poolAddress,
    UNISWAP_V3_POOL_ABI,
    provider
  );

  // Get current position
  const position = await positionManager.positions(config.positionNFTId);
  const currentTickLower = Number(position.tickLower);
  const currentTickUpper = Number(position.tickUpper);
  const currentLiquidity = position.liquidity;

  // Get current pool price
  const slot0 = await poolContract.slot0();
  const currentSqrtPriceX96 = slot0.sqrtPriceX96;
  const currentTick = slot0.tick;

  const steps: string[] = [];
  let action: 'increase' | 'decrease' | 'changeRange' | 'collect' | 'collectAndChange' = 'collect';

  // Determine action
  if (options.collectFees) {
    steps.push('1. Collect accumulated fees');
    action = 'collect';
  }

  if (options.decreaseLiquidity && options.liquidityAmount) {
    steps.push(`2. Decrease liquidity by ${options.liquidityAmount.toString()}`);
    action = 'decrease';
    
    // Calculate amounts to receive
    const sqrtPriceAX96 = tickToSqrtPriceX96(currentTickLower);
    const sqrtPriceBX96 = tickToSqrtPriceX96(currentTickUpper);
    const amounts = getAmountsForLiquidity(
      currentSqrtPriceX96,
      sqrtPriceAX96,
      sqrtPriceBX96,
      options.liquidityAmount
    );
    
    return {
      action: 'decrease',
      currentTickLower,
      currentTickUpper,
      currentLiquidity,
      amount0ToReceive: amounts.amount0,
      amount1ToReceive: amounts.amount1,
      steps,
    };
  }

  if (options.increaseLiquidity) {
    steps.push('2. Increase liquidity');
    action = 'increase';
    
    // Calculate liquidity from amounts
    let amount0Needed = options.amount0Desired || 0n;
    let amount1Needed = options.amount1Desired || 0n;
    
    if (amount0Needed === 0n && amount1Needed === 0n) {
      // Need to calculate optimal amounts based on current price and range
      const sqrtPriceAX96 = tickToSqrtPriceX96(currentTickLower);
      const sqrtPriceBX96 = tickToSqrtPriceX96(currentTickUpper);
      
      // For simplicity, use current price to determine ratio
      // In practice, you'd want to calculate optimal amounts
      return {
        action: 'increase',
        currentTickLower,
        currentTickUpper,
        currentLiquidity,
        steps: [...steps, '⚠️ Need to provide amount0Desired and amount1Desired'],
      };
    }
    
    return {
      action: 'increase',
      currentTickLower,
      currentTickUpper,
      currentLiquidity,
      amount0Needed,
      amount1Needed,
      amount0Min: options.amount0Min || 0n,
      amount1Min: options.amount1Min || 0n,
      steps,
    };
  }

  if (options.newTickLower !== undefined && options.newTickUpper !== undefined) {
    steps.push(`2. Change range from [${currentTickLower}, ${currentTickUpper}] to [${options.newTickLower}, ${options.newTickUpper}]`);
    steps.push('3. Remove all current liquidity');
    steps.push('4. Add liquidity with new range');
    action = 'collectAndChange';
    
    // Calculate amounts needed for new range
    const newSqrtPriceAX96 = tickToSqrtPriceX96(options.newTickLower);
    const newSqrtPriceBX96 = tickToSqrtPriceX96(options.newTickUpper);
    
    // Get current token balances in position
    const exposure = await calculateExposure(config, yourAddress, provider);
    
    // Estimate amounts needed (simplified - in practice need more complex calculation)
    return {
      action: 'collectAndChange',
      currentTickLower,
      currentTickUpper,
      newTickLower: options.newTickLower,
      newTickUpper: options.newTickUpper,
      currentLiquidity,
      steps,
    };
  }

  return {
    action,
    currentTickLower,
    currentTickUpper,
    currentLiquidity,
    steps,
  };
}

/**
 * Execute V3 rebalance transaction
 */
export async function executeV3Rebalance(
  config: Config,
  privateKey: string,
  options: V3RebalanceOptions,
  provider: ethers.Provider,
  dryRun: boolean = true
): Promise<{ success: boolean; txHash?: string; message: string }> {
  if (!config.positionNFTId || !config.positionManager) {
    return {
      success: false,
      message: 'Rebalancing only works for NFT positions. Provide POSITION_NFT_ID and POSITION_MANAGER.',
    };
  }

  const wallet = new ethers.Wallet(privateKey, provider);
  const yourAddress = wallet.address;

  // Create plan first
  const plan = await createV3RebalancePlan(config, yourAddress, options, provider);
  if (!plan) {
    return {
      success: false,
      message: 'Could not create rebalance plan.',
    };
  }

  console.log('\n📋 Rebalance Plan:');
  plan.steps.forEach((step, i) => console.log(`  ${step}`));
  console.log('');

  if (dryRun) {
    return {
      success: true,
      message: 'Dry run mode - no transaction sent. Set dryRun=false to execute.',
    };
  }

  const positionManager = new ethers.Contract(
    config.positionManager,
    UNISWAP_V3_NFT_POSITION_MANAGER_ABI,
    wallet
  );

  try {
    // Collect fees
    if (options.collectFees) {
      const MaxUint128 = (BigInt(2) ** BigInt(128)) - BigInt(1);
      const collectTx = await positionManager.collect(
        {
          tokenId: config.positionNFTId,
          recipient: yourAddress,
          amount0Max: MaxUint128,
          amount1Max: MaxUint128,
        }
      );
      console.log(`✅ Collecting fees: ${collectTx.hash}`);
      await collectTx.wait();
    }

    // Decrease liquidity
    if (options.decreaseLiquidity && options.liquidityAmount) {
      const decreaseTx = await positionManager.decreaseLiquidity(
        {
          tokenId: config.positionNFTId,
          liquidity: options.liquidityAmount,
          amount0Min: 0n,
          amount1Min: 0n,
          deadline: Math.floor(Date.now() / 1000) + 60 * 20, // 20 minutes
        }
      );
      console.log(`✅ Decreasing liquidity: ${decreaseTx.hash}`);
      await decreaseTx.wait();
    }

    // Increase liquidity
    if (options.increaseLiquidity && options.amount0Desired && options.amount1Desired) {
      // Approve tokens first
      const token0 = await new ethers.Contract(config.tokenA, ERC20_ABI, wallet).getAddress();
      const token1 = await new ethers.Contract(config.tokenB, ERC20_ABI, wallet).getAddress();
      
      // Check which is token0 and token1 in pool
      const poolContract = new ethers.Contract(config.poolAddress, UNISWAP_V3_POOL_ABI, provider);
      const poolToken0 = await poolContract.token0();
      const poolToken1 = await poolContract.token1();
      
      const isToken0TokenA = poolToken0.toLowerCase() === config.tokenA.toLowerCase();
      const amount0 = isToken0TokenA ? options.amount0Desired : options.amount1Desired;
      const amount1 = isToken0TokenA ? options.amount1Desired : options.amount0Desired;
      
      // Approve
      const token0Contract = new ethers.Contract(poolToken0, ERC20_ABI, wallet);
      const token1Contract = new ethers.Contract(poolToken1, ERC20_ABI, wallet);
      
      await token0Contract.approve(config.positionManager, amount0);
      await token1Contract.approve(config.positionManager, amount1);
      
      const increaseTx = await positionManager.increaseLiquidity(
        {
          tokenId: config.positionNFTId,
          amount0Desired: amount0,
          amount1Desired: amount1,
          amount0Min: options.amount0Min || 0n,
          amount1Min: options.amount1Min || 0n,
          deadline: Math.floor(Date.now() / 1000) + 60 * 20,
        }
      );
      console.log(`✅ Increasing liquidity: ${increaseTx.hash}`);
      await increaseTx.wait();
    }

    // Change range (complex - requires remove + add)
    if (options.newTickLower !== undefined && options.newTickUpper !== undefined) {
      return {
        success: false,
        message: 'Changing range requires: 1) Collect fees, 2) Remove all liquidity, 3) Add liquidity with new range. This is a multi-step process. Use Uniswap interface or implement full flow.',
      };
    }

    return {
      success: true,
      message: 'Rebalance executed successfully.',
    };
  } catch (error) {
    return {
      success: false,
      message: `Error executing rebalance: ${error instanceof Error ? error.message : 'Unknown error'}`,
    };
  }
}
