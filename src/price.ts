/**
 * Calculate LP token price from underlying token amounts and prices
 */

export interface TokenPrice {
  tokenA: number; // Price in USD or base currency
  tokenB: number;
}

export interface LPPriceResult {
  lpPrice: number;
  tokenAValue: number;
  tokenBValue: number;
  totalValue: number;
  breakdown: {
    tokenA: {
      amount: string;
      price: number;
      value: number;
    };
    tokenB: {
      amount: string;
      price: number;
      value: number;
    };
  };
}

/**
 * Calculate LP token price based on underlying token amounts and prices
 * 
 * @param tokenAAmount - Amount of token A per 1 LP token (formatted string)
 * @param tokenBAmount - Amount of token B per 1 LP token (formatted string)
 * @param prices - Prices of token A and token B
 * @returns LP token price and breakdown
 */
export function calculateLPTokenPrice(
  tokenAAmount: string,
  tokenBAmount: string,
  prices: TokenPrice
): LPPriceResult {
  const amountA = parseFloat(tokenAAmount);
  const amountB = parseFloat(tokenBAmount);
  const priceA = prices.tokenA;
  const priceB = prices.tokenB;

  const tokenAValue = amountA * priceA;
  const tokenBValue = amountB * priceB;
  const totalValue = tokenAValue + tokenBValue;

  return {
    lpPrice: totalValue, // Price of 1 LP token
    tokenAValue,
    tokenBValue,
    totalValue,
    breakdown: {
      tokenA: {
        amount: tokenAAmount,
        price: priceA,
        value: tokenAValue,
      },
      tokenB: {
        amount: tokenBAmount,
        price: priceB,
        value: tokenBValue,
      },
    },
  };
}

/**
 * Format price with currency symbol
 */
export function formatPrice(price: number, currency: string = 'USD'): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 18,
  }).format(price);
}
