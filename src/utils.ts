import { ethers } from 'ethers';

/**
 * Format a bigint value with decimals to a human-readable string
 */
export function formatTokenAmount(amount: bigint, decimals: number): string {
  const divisor = BigInt(10 ** decimals);
  const wholePart = amount / divisor;
  const fractionalPart = amount % divisor;
  
  if (fractionalPart === 0n) {
    return wholePart.toString();
  }
  
  const fractionalStr = fractionalPart.toString().padStart(decimals, '0');
  const trimmedFractional = fractionalStr.replace(/0+$/, '');
  
  if (trimmedFractional === '') {
    return wholePart.toString();
  }
  
  return `${wholePart}.${trimmedFractional}`;
}

/**
 * Calculate amounts for V3 pool position
 * Based on Uniswap V3 math: https://docs.uniswap.org/contracts/v3/reference/core/libraries/TickMath
 */
export function getAmountsForLiquidity(
  sqrtPriceX96: bigint,
  sqrtPriceAX96: bigint,
  sqrtPriceBX96: bigint,
  liquidity: bigint
): { amount0: bigint; amount1: bigint } {
  let amount0 = 0n;
  let amount1 = 0n;

  if (sqrtPriceX96 < sqrtPriceAX96) {
    // Current price is below range - only token0
    amount0 = getAmount0ForLiquidity(sqrtPriceAX96, sqrtPriceBX96, liquidity);
  } else if (sqrtPriceX96 >= sqrtPriceBX96) {
    // Current price is above range - only token1
    amount1 = getAmount1ForLiquidity(sqrtPriceAX96, sqrtPriceBX96, liquidity);
  } else {
    // Current price is in range - both tokens
    amount0 = getAmount0ForLiquidity(sqrtPriceX96, sqrtPriceBX96, liquidity);
    amount1 = getAmount1ForLiquidity(sqrtPriceAX96, sqrtPriceX96, liquidity);
  }

  return { amount0, amount1 };
}

function getAmount0ForLiquidity(
  sqrtRatioAX96: bigint,
  sqrtRatioBX96: bigint,
  liquidity: bigint
): bigint {
  if (sqrtRatioAX96 > sqrtRatioBX96) {
    [sqrtRatioAX96, sqrtRatioBX96] = [sqrtRatioBX96, sqrtRatioAX96];
  }
  
  const numerator = liquidity * (sqrtRatioBX96 - sqrtRatioAX96);
  const denominator = sqrtRatioBX96 * sqrtRatioAX96;
  
  return (numerator * BigInt(2 ** 96)) / denominator;
}

function getAmount1ForLiquidity(
  sqrtRatioAX96: bigint,
  sqrtRatioBX96: bigint,
  liquidity: bigint
): bigint {
  if (sqrtRatioAX96 > sqrtRatioBX96) {
    [sqrtRatioAX96, sqrtRatioBX96] = [sqrtRatioBX96, sqrtRatioAX96];
  }
  
  return (liquidity * (sqrtRatioBX96 - sqrtRatioAX96)) / BigInt(2 ** 96);
}

/**
 * Convert tick to sqrt price (Q96 format)
 * Formula: sqrt(1.0001^tick) * 2^96
 */
export function tickToSqrtPriceX96(tick: number): bigint {
  const Q96 = BigInt(2 ** 96);
  const absTick = Math.abs(tick);
  
  // Calculate 1.0001^absTick using approximation
  // For large ticks, we use the formula: sqrt(1.0001^tick) = 1.0001^(tick/2)
  // We'll use a simpler approximation for now
  const tickRatio = BigInt(Math.floor(1.0001 ** absTick * Number(Q96)));
  
  let ratio: bigint;
  if (absTick <= 443636) {
    // For smaller ticks, use direct calculation
    const base = BigInt(Math.floor(1.0001 ** absTick * 1e18));
    ratio = (base * Q96) / BigInt(1e18);
  } else {
    // For larger ticks, use bit manipulation (simplified)
    ratio = Q96;
    // This is a simplified version - for production, use a proper library
    for (let i = 0; i < Math.min(absTick, 1000); i++) {
      ratio = (ratio * BigInt(10001)) / BigInt(10000);
    }
  }
  
  if (tick < 0) {
    ratio = (Q96 * Q96) / ratio;
  }
  
  return ratio;
}
