import { ethers } from 'ethers';
import { Config } from './config';
import { calculateLPTokenAmounts } from './index';
import { ERC20_ABI, UNISWAP_V3_POOL_ABI } from './abis';
import { tickToSqrtPriceX96 } from './utils';

export interface PositionStatus {
  inRange: boolean;
  priceInRange: boolean;
  distanceToLower: number; // Percentage distance to lower bound
  distanceToUpper: number; // Percentage distance to upper bound
  currentPrice: number; // Current price in terms of token1/token0
  lowerPrice: number;
  upperPrice: number;
  riskLevel: 'safe' | 'warning' | 'critical'; // safe = in range, warning = near edge, critical = out of range
}

export interface Exposure {
  lpTokenBalance: string;
  tokenAExposure: {
    amount: string;
    formatted: string;
    raw: bigint;
  };
  tokenBExposure: {
    amount: string;
    formatted: string;
    raw: bigint;
  };
  positionStatus?: PositionStatus;
  recommendation?: string;
}

/**
 * Calculate your exposure from LP token balance
 */
export async function calculateExposure(
  config: Config,
  yourAddress: string,
  provider: ethers.Provider
): Promise<Exposure> {
  // Get your LP token balance
  const lpTokenContract = new ethers.Contract(config.lpToken, ERC20_ABI, provider);
  const lpBalance = await lpTokenContract.balanceOf(yourAddress);

  // Get amounts per 1 LP token
  const amountsPerLP = await calculateLPTokenAmounts(config);

  // Calculate your total exposure
  const oneLP = BigInt(10 ** 18);
  const tokenAExposureRaw = (amountsPerLP.tokenA.raw * lpBalance) / oneLP;
  const tokenBExposureRaw = (amountsPerLP.tokenB.raw * lpBalance) / oneLP;

  // Format LP balance
  const lpDecimals = await lpTokenContract.decimals().catch(() => 18);
  const lpBalanceFormatted = formatAmount(lpBalance, Number(lpDecimals));

  // Get position status for V3 pools
  let positionStatus: PositionStatus | undefined;
  let recommendation: string | undefined;

  if (config.poolType === 'v3' || config.poolType === 'auto') {
    try {
      positionStatus = await getV3PositionStatus(config, provider);
      
      if (positionStatus) {
        if (!positionStatus.inRange) {
          recommendation = `⚠️ OUT OF RANGE: Position is 100% ${positionStatus.priceInRange ? 'Token B' : 'Token A'}. Consider rebalancing or adjusting your hedge.`;
        } else if (positionStatus.riskLevel === 'warning') {
          const nearEdge = positionStatus.distanceToLower < 10 || positionStatus.distanceToUpper < 10;
          recommendation = `⚠️ NEAR RANGE EDGE: Price is close to ${nearEdge && positionStatus.distanceToLower < positionStatus.distanceToUpper ? 'lower' : 'upper'} bound. Monitor closely.`;
        } else {
          recommendation = `✅ IN RANGE: Position is active. Current exposure: ${formatAmount(tokenAExposureRaw, amountsPerLP.tokenA.decimals)} Token A, ${formatAmount(tokenBExposureRaw, amountsPerLP.tokenB.decimals)} Token B.`;
        }
      }
    } catch (error) {
      // Could not get position status, that's okay
    }
  }

  return {
    lpTokenBalance: lpBalanceFormatted,
    tokenAExposure: {
      amount: formatAmount(tokenAExposureRaw, amountsPerLP.tokenA.decimals),
      formatted: formatAmount(tokenAExposureRaw, amountsPerLP.tokenA.decimals),
      raw: tokenAExposureRaw,
    },
    tokenBExposure: {
      amount: formatAmount(tokenBExposureRaw, amountsPerLP.tokenB.decimals),
      formatted: formatAmount(tokenBExposureRaw, amountsPerLP.tokenB.decimals),
      raw: tokenBExposureRaw,
    },
    positionStatus,
    recommendation,
  };
}

/**
 * Get V3 position status (in range, out of range, near edge)
 */
async function getV3PositionStatus(
  config: Config,
  provider: ethers.Provider
): Promise<PositionStatus | undefined> {
  try {
    const poolContract = new ethers.Contract(
      config.poolAddress,
      UNISWAP_V3_POOL_ABI,
      provider
    );

    const slot0 = await poolContract.slot0();
    const currentSqrtPriceX96 = slot0.sqrtPriceX96;
    const currentTick = slot0.tick;

    // Get tick range
    let tickLower: number | undefined;
    let tickUpper: number | undefined;

    // Try to get from config or query from wrapper/NFT
    if (config.tickLower !== undefined && config.tickUpper !== undefined) {
      tickLower = config.tickLower;
      tickUpper = config.tickUpper;
    } else {
      // Try to query from wrapper
      try {
        const wrapperABI = [
          'function lowerTick() view returns (int24)',
          'function upperTick() view returns (int24)',
          'function tickLower() view returns (int24)',
          'function tickUpper() view returns (int24)',
        ];
        const wrapper = new ethers.Contract(config.lpToken, wrapperABI, provider);
        try {
          tickLower = Number(await wrapper.lowerTick());
          tickUpper = Number(await wrapper.upperTick());
        } catch {
          tickLower = Number(await wrapper.tickLower());
          tickUpper = Number(await wrapper.tickUpper());
        }
      } catch {
        // Could not get tick range
        return undefined;
      }
    }

    if (tickLower === undefined || tickUpper === undefined) {
      return undefined;
    }

    // Calculate prices
    const Q96 = BigInt(2 ** 96);
    const currentPrice = Number(currentSqrtPriceX96) ** 2 / Number(Q96) ** 2;
    const lowerSqrtPrice = tickToSqrtPriceX96(tickLower);
    const upperSqrtPrice = tickToSqrtPriceX96(tickUpper);
    const lowerPrice = Number(lowerSqrtPrice) ** 2 / Number(Q96) ** 2;
    const upperPrice = Number(upperSqrtPrice) ** 2 / Number(Q96) ** 2;

    // Check if in range
    const inRange = currentTick >= tickLower && currentTick <= tickUpper;
    const priceInRange = currentPrice >= lowerPrice && currentPrice <= upperPrice;

    // Calculate distance to bounds
    const rangeSize = upperPrice - lowerPrice;
    const distanceToLower = ((currentPrice - lowerPrice) / rangeSize) * 100;
    const distanceToUpper = ((upperPrice - currentPrice) / rangeSize) * 100;

    // Determine risk level
    let riskLevel: 'safe' | 'warning' | 'critical';
    if (!inRange) {
      riskLevel = 'critical';
    } else if (distanceToLower < 10 || distanceToUpper < 10) {
      riskLevel = 'warning';
    } else {
      riskLevel = 'safe';
    }

    return {
      inRange,
      priceInRange,
      distanceToLower: Math.max(0, distanceToLower),
      distanceToUpper: Math.max(0, distanceToUpper),
      currentPrice,
      lowerPrice,
      upperPrice,
      riskLevel,
    };
  } catch (error) {
    return undefined;
  }
}

function formatAmount(amount: bigint, decimals: number): string {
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
