import { ethers } from 'ethers';
import { Config } from './config';
import { calculateExposure, PositionStatus } from './exposure';
import { UNISWAP_V3_NFT_POSITION_MANAGER_ABI } from './abis';

export interface RebalanceOptions {
  newTickLower?: number;
  newTickUpper?: number;
  increaseLiquidity?: boolean;
  decreaseLiquidity?: boolean;
  liquidityAmount?: bigint; // Amount to add/remove
}

export interface RebalanceResult {
  success: boolean;
  message: string;
  transactionHash?: string;
}

/**
 * Rebalance V3 position
 * For NFT positions: Can increase/decrease liquidity or change range
 * For wrapper contracts: Depends on wrapper implementation
 */
export async function rebalanceV3Position(
  config: Config,
  privateKey: string,
  options: RebalanceOptions,
  provider: ethers.Provider
): Promise<RebalanceResult> {
  const wallet = new ethers.Wallet(privateKey, provider);
  const yourAddress = wallet.address;

  // Check current exposure and status
  const { calculateExposure } = await import('./exposure');
  const exposure = await calculateExposure(config, yourAddress, provider);

  if (!exposure.positionStatus) {
    return {
      success: false,
      message: 'Could not determine position status. Cannot rebalance.',
    };
  }

  // For NFT positions
  if (config.positionNFTId !== undefined && config.positionManager) {
    return await rebalanceNFTPosition(
      config,
      wallet,
      options,
      exposure.positionStatus,
      provider
    );
  }

  // For wrapper contracts - depends on wrapper implementation
  // Most wrappers don't support direct rebalancing, user needs to use protocol interface
  return {
    success: false,
    message: 'Rebalancing wrapper contracts requires using the protocol\'s interface. Wrapper contracts typically don\'t expose rebalance functions directly.',
  };
}

async function rebalanceNFTPosition(
  config: Config,
  wallet: ethers.Wallet,
  options: RebalanceOptions,
  currentStatus: PositionStatus,
  provider: ethers.Provider
): Promise<RebalanceResult> {
  const positionManager = new ethers.Contract(
    config.positionManager!,
    UNISWAP_V3_NFT_POSITION_MANAGER_ABI,
    wallet
  );

  try {
    // Get current position info
    const position = await positionManager.positions(config.positionNFTId!);
    const currentTickLower = Number(position.tickLower);
    const currentTickUpper = Number(position.tickUpper);
    const currentLiquidity = position.liquidity;

    // Determine what to do
    if (options.newTickLower !== undefined && options.newTickUpper !== undefined) {
      // Changing range - need to collect fees, remove liquidity, then add with new range
      return {
        success: false,
        message: 'Changing tick range requires: 1) Collect fees, 2) Remove all liquidity, 3) Add liquidity with new range. This is complex and should be done through Uniswap interface or a specialized contract.',
      };
    }

    if (options.increaseLiquidity && options.liquidityAmount) {
      // Increase liquidity - need token amounts
      return {
        success: false,
        message: 'To increase liquidity, you need to provide token0 and token1 amounts. Use Uniswap interface or calculate amounts using getAmountsForLiquidity.',
      };
    }

    if (options.decreaseLiquidity && options.liquidityAmount) {
      // Decrease liquidity
      try {
        // Calculate amounts to receive
        // This is complex - would need pool contract and tick math
        return {
          success: false,
          message: 'Decreasing liquidity requires calculating token amounts. Use Uniswap interface for safety.',
        };
      } catch (error) {
        return {
          success: false,
          message: `Error decreasing liquidity: ${error instanceof Error ? error.message : 'Unknown error'}`,
        };
      }
    }

    return {
      success: false,
      message: 'No valid rebalance operation specified. Provide newTickLower/newTickUpper to change range, or increaseLiquidity/decreaseLiquidity with liquidityAmount.',
    };
  } catch (error) {
    return {
      success: false,
      message: `Error accessing position: ${error instanceof Error ? error.message : 'Unknown error'}`,
    };
  }
}

/**
 * Get rebalance recommendations based on position status
 */
export function getRebalanceRecommendation(
  status: PositionStatus,
  exposure: { tokenAExposure: { formatted: string }; tokenBExposure: { formatted: string } }
): string {
  if (status.riskLevel === 'critical') {
    return `⚠️ CRITICAL: Position is OUT OF RANGE. You're 100% exposed to one token. ` +
           `Consider: 1) Collecting fees and removing liquidity, 2) Moving range to current price, 3) Adjusting your hedge to match current exposure.`;
  }

  if (status.riskLevel === 'warning') {
    const nearLower = status.distanceToLower < status.distanceToUpper;
    return `⚠️ WARNING: Price is near ${nearLower ? 'lower' : 'upper'} bound (${nearLower ? status.distanceToLower.toFixed(1) : status.distanceToUpper.toFixed(1)}% away). ` +
           `Consider: 1) Moving range to center around current price, 2) Adjusting hedge as price approaches edge.`;
  }

  return `✅ Position is in range. Current exposure: ${exposure.tokenAExposure.formatted} Token A, ${exposure.tokenBExposure.formatted} Token B. ` +
         `Monitor and adjust hedge as price moves within range.`;
}
