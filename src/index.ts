import 'dotenv/config';
import { ethers } from 'ethers';
import { Config, defaultConfig } from './config';
import { ERC20_ABI, KODIAK_ISLAND_ABI, UNISWAP_V3_POOL_ABI, UNISWAP_V3_NFT_POSITION_MANAGER_ABI, V3_WRAPPER_ABI } from './abis';
import { formatTokenAmount, getAmountsForLiquidity, tickToSqrtPriceX96 } from './utils';
export { calculateLPTokenPrice, formatPrice, type TokenPrice, type LPPriceResult } from './price';
export { calculateExposure, type Exposure, type PositionStatus } from './exposure';

export interface TokenAmounts {
  tokenA: {
    raw: bigint;
    formatted: string;
    decimals: number;
  };
  tokenB: {
    raw: bigint;
    formatted: string;
    decimals: number;
  };
}

/**
 * Detect if the LP token is a Kodiak Island by checking for getUnderlyingBalances function
 */
async function isKodiakIsland(
  provider: ethers.Provider,
  lpTokenAddress: string
): Promise<boolean> {
  try {
    const contract = new ethers.Contract(lpTokenAddress, KODIAK_ISLAND_ABI, provider);
    // Try to call getUnderlyingBalances - if it exists, it's a Kodiak Island
    await contract.getUnderlyingBalances.staticCall();
    return true;
  } catch {
    return false;
  }
}

/**
 * Calculate token amounts for Kodiak Island LP token
 */
async function calculateKodiakIslandAmounts(
  provider: ethers.Provider,
  config: Config
): Promise<TokenAmounts> {
  const islandContract = new ethers.Contract(
    config.lpToken,
    KODIAK_ISLAND_ABI,
    provider
  );

  // Get total underlying balances
  const [totalAmount0, totalAmount1] = await islandContract.getUnderlyingBalances();
  const totalSupply = await islandContract.totalSupply();

  // Get token addresses from island
  const islandToken0 = await islandContract.token0();
  const islandToken1 = await islandContract.token1();

  // Determine which token is tokenA and which is tokenB
  const isToken0TokenA = islandToken0.toLowerCase() === config.tokenA.toLowerCase();
  const totalAmountA = isToken0TokenA ? totalAmount0 : totalAmount1;
  const totalAmountB = isToken0TokenA ? totalAmount1 : totalAmount0;

  // Calculate per 1 LP token (using 1e18 for precision)
  const oneLP = BigInt(10 ** 18);
  const amountA = (totalAmountA * oneLP) / totalSupply;
  const amountB = (totalAmountB * oneLP) / totalSupply;

  // Get decimals
  const tokenAContract = new ethers.Contract(config.tokenA, ERC20_ABI, provider);
  const tokenBContract = new ethers.Contract(config.tokenB, ERC20_ABI, provider);
  const decimalsA = await tokenAContract.decimals();
  const decimalsB = await tokenBContract.decimals();

  return {
    tokenA: {
      raw: amountA,
      formatted: formatTokenAmount(amountA, Number(decimalsA)),
      decimals: Number(decimalsA),
    },
    tokenB: {
      raw: amountB,
      formatted: formatTokenAmount(amountB, Number(decimalsB)),
      decimals: Number(decimalsB),
    },
  };
}

/**
 * Get tick range and position liquidity for V3 pool
 * Tries multiple methods in order of preference
 */
async function getV3PositionInfo(
  provider: ethers.Provider,
  config: Config,
  poolContract: ethers.Contract
): Promise<{ tickLower: number; tickUpper: number; positionLiquidity: bigint } | null> {
  // Method 1: Use provided tick range from config
  if (config.tickLower !== undefined && config.tickUpper !== undefined) {
    // For NFT positions, use position manager address; for ERC20, use lpToken
    const positionOwner = config.positionManager || config.lpToken;
    
    // Get position liquidity from pool
    const positionKey = ethers.keccak256(
      ethers.AbiCoder.defaultAbiCoder().encode(
        ['address', 'int24', 'int24'],
        [positionOwner, config.tickLower, config.tickUpper]
      )
    );
    try {
      const position = await poolContract.positions(positionKey);
      return {
        tickLower: config.tickLower,
        tickUpper: config.tickUpper,
        positionLiquidity: position.liquidity,
      };
    } catch {
      // Position might not exist, but we can still use the ticks
      return {
        tickLower: config.tickLower,
        tickUpper: config.tickUpper,
        positionLiquidity: 0n, // Will calculate from wrapper
      };
    }
  }

  // Method 2: Query from NFT Position Manager
  if (config.positionNFTId !== undefined && config.positionManager) {
    try {
      const positionManager = new ethers.Contract(
        config.positionManager,
        UNISWAP_V3_NFT_POSITION_MANAGER_ABI,
        provider
      );
      const position = await positionManager.positions(config.positionNFTId);
      return {
        tickLower: Number(position.tickLower),
        tickUpper: Number(position.tickUpper),
        positionLiquidity: position.liquidity,
      };
    } catch (error) {
      console.warn(`Failed to query position from NFT manager: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  // Method 3: Query from LP token wrapper contract (many wrappers expose tick range)
  // This is the most common case - most V3 LP wrappers expose lowerTick()/upperTick()
  try {
    const wrapperContract = new ethers.Contract(
      config.lpToken,
      V3_WRAPPER_ABI,
      provider
    );

    let tickLower: number | null = null;
    let tickUpper: number | null = null;
    let positionLiquidity: bigint | null = null;

    // Try different function name patterns (most wrappers use one of these)
    try {
      tickLower = Number(await wrapperContract.lowerTick());
      tickUpper = Number(await wrapperContract.upperTick());
    } catch {
      try {
        tickLower = Number(await wrapperContract.tickLower());
        tickUpper = Number(await wrapperContract.tickUpper());
      } catch {
        // Try position() function that returns all info
        try {
          const position = await wrapperContract.position();
          tickLower = Number(position.tickLower);
          tickUpper = Number(position.tickUpper);
          positionLiquidity = position.liquidity;
        } catch {
          // No tick info available from wrapper
        }
      }
    }

    // Try to get liquidity if not already retrieved
    if (positionLiquidity === null) {
      try {
        positionLiquidity = await wrapperContract.liquidity();
      } catch {
        // Liquidity not available from wrapper
      }
    }

    if (tickLower !== null && tickUpper !== null) {
      return {
        tickLower,
        tickUpper,
        positionLiquidity: positionLiquidity || 0n,
      };
    }
  } catch {
    // Wrapper doesn't expose tick info - will try other methods or error
  }

  return null;
}

/**
 * Calculate token amounts for V3 pool LP token
 * For accurate results, requires tick range (tickLower and tickUpper)
 */
async function calculateV3PoolAmounts(
  provider: ethers.Provider,
  config: Config
): Promise<TokenAmounts> {
  const poolContract = new ethers.Contract(
    config.poolAddress,
    UNISWAP_V3_POOL_ABI,
    provider
  );

  // Get pool info
  const [token0, token1, slot0] = await Promise.all([
    poolContract.token0(),
    poolContract.token1(),
    poolContract.slot0(),
  ]);

  const sqrtPriceX96 = slot0.sqrtPriceX96;
  const currentTick = slot0.tick;

  // Determine which token is tokenA and which is tokenB
  const isToken0TokenA = token0.toLowerCase() === config.tokenA.toLowerCase();

  // Check if this is an NFT position (not ERC20)
  let isNFTPosition = false;
  let lpSupply: bigint = 1n; // Default to 1 for NFT positions

  // Try to detect if it's an ERC20 or NFT
  try {
    const lpTokenContract = new ethers.Contract(config.lpToken, ERC20_ABI, provider);
    lpSupply = await lpTokenContract.totalSupply();
    
    if (lpSupply === 0n) {
      throw new Error('LP token total supply is zero');
    }
  } catch (error) {
    // If totalSupply() fails, it might be an NFT position
    // Check if we have positionNFTId - if so, it's definitely an NFT
    if (config.positionNFTId !== undefined) {
      isNFTPosition = true;
      lpSupply = 1n; // NFT positions are unique, so "1 LP token" = 1 NFT
    } else {
      // Try to detect if it's ERC721 (NFT)
      try {
        const ERC721_ABI = ['function ownerOf(uint256) view returns (address)'];
        const nftContract = new ethers.Contract(config.lpToken, ERC721_ABI, provider);
        // If we can call ownerOf with any ID, it's likely an NFT contract
        // But we don't know the token ID, so we'll throw an error
        throw new Error(
          'LP token appears to be an NFT position. Please provide POSITION_NFT_ID and POSITION_MANAGER in config.'
        );
      } catch {
        // Re-throw original error
        throw new Error(
          `Failed to get LP token total supply. ` +
          `If this is an NFT position, provide POSITION_NFT_ID and POSITION_MANAGER. ` +
          `Error: ${error instanceof Error ? error.message : 'Unknown error'}`
        );
      }
    }
  }

  // Try to get position info (tick range and liquidity)
  const positionInfo = await getV3PositionInfo(provider, config, poolContract);

  let totalAmount0: bigint = 0n;
  let totalAmount1: bigint = 0n;

  if (positionInfo) {
    // We have tick range - calculate accurately
    const { tickLower, tickUpper, positionLiquidity } = positionInfo;
    
    const sqrtPriceAX96 = tickToSqrtPriceX96(tickLower);
    const sqrtPriceBX96 = tickToSqrtPriceX96(tickUpper);

    // Use position liquidity if available, otherwise calculate from wrapper reserves
    if (positionLiquidity > 0n) {
      const amounts = getAmountsForLiquidity(
        sqrtPriceX96,
        sqrtPriceAX96,
        sqrtPriceBX96,
        positionLiquidity
      );
      totalAmount0 = amounts.amount0;
      totalAmount1 = amounts.amount1;
    } else {
      // Try to get reserves from wrapper
      let foundReserves = false;
      try {
        const wrapperABI = [
          'function getReserves() view returns (uint256, uint256)',
          'function totalAssets() view returns (uint256, uint256)',
          'function getTotalAmounts() view returns (uint256, uint256)',
        ];
        const wrapperContract = new ethers.Contract(config.lpToken, wrapperABI, provider);
        
        try {
          [totalAmount0, totalAmount1] = await wrapperContract.getReserves();
          foundReserves = true;
        } catch {
          try {
            [totalAmount0, totalAmount1] = await wrapperContract.totalAssets();
            foundReserves = true;
          } catch {
            [totalAmount0, totalAmount1] = await wrapperContract.getTotalAmounts();
            foundReserves = true;
          }
        }
      } catch {
        foundReserves = false;
      }

      if (!foundReserves) {
        // Calculate from position key if we can determine it
        const positionKey = ethers.keccak256(
          ethers.AbiCoder.defaultAbiCoder().encode(
            ['address', 'int24', 'int24'],
            [config.lpToken, tickLower, tickUpper]
          )
        );
        try {
          const position = await poolContract.positions(positionKey);
          const amounts = getAmountsForLiquidity(
            sqrtPriceX96,
            sqrtPriceAX96,
            sqrtPriceBX96,
            position.liquidity
          );
          totalAmount0 = amounts.amount0;
          totalAmount1 = amounts.amount1;
        } catch {
          throw new Error(
            `Cannot calculate V3 amounts: Need either tick range (tickLower, tickUpper) or wrapper contract with reserves. ` +
            `Found tick range (${tickLower}, ${tickUpper}) but cannot determine position liquidity. ` +
            `Please provide tickLower and tickUpper in config, or ensure wrapper exposes reserves.`
          );
        }
      }
    }
  } else {
    // No tick range available - try to get reserves from wrapper
    let foundReserves = false;
    try {
      const wrapperABI = [
        'function getReserves() view returns (uint256, uint256)',
        'function totalAssets() view returns (uint256, uint256)',
        'function getTotalAmounts() view returns (uint256, uint256)',
      ];
      const wrapperContract = new ethers.Contract(config.lpToken, wrapperABI, provider);
      
      try {
        [totalAmount0, totalAmount1] = await wrapperContract.getReserves();
        foundReserves = true;
      } catch {
        try {
          [totalAmount0, totalAmount1] = await wrapperContract.totalAssets();
          foundReserves = true;
        } catch {
          [totalAmount0, totalAmount1] = await wrapperContract.getTotalAmounts();
          foundReserves = true;
        }
      }
    } catch {
      foundReserves = false;
    }

    if (!foundReserves) {
      throw new Error(
        `Cannot calculate V3 amounts accurately without tick range. ` +
        `Please provide one of the following:\n` +
        `  1. tickLower and tickUpper in config\n` +
        `  2. positionNFTId and positionManager (for NFT positions)\n` +
        `  3. Ensure LP token wrapper exposes lowerTick()/upperTick() functions\n` +
        `  4. Ensure LP token wrapper exposes getReserves() or similar function`
      );
    }
  }

  const totalAmountA = isToken0TokenA ? totalAmount0 : totalAmount1;
  const totalAmountB = isToken0TokenA ? totalAmount1 : totalAmount0;

  // Calculate per 1 LP token (using 1e18 for precision)
  // For NFT positions, lpSupply = 1, so this gives amounts for 1 NFT
  // For ERC20 LP tokens, this gives amounts per 1 LP token
  const oneLP = BigInt(10 ** 18);
  const amountA = (totalAmountA * oneLP) / lpSupply;
  const amountB = (totalAmountB * oneLP) / lpSupply;

  // Get decimals
  const tokenAContract = new ethers.Contract(config.tokenA, ERC20_ABI, provider);
  const tokenBContract = new ethers.Contract(config.tokenB, ERC20_ABI, provider);
  const decimalsA = await tokenAContract.decimals();
  const decimalsB = await tokenBContract.decimals();

  return {
    tokenA: {
      raw: amountA,
      formatted: formatTokenAmount(amountA, Number(decimalsA)),
      decimals: Number(decimalsA),
    },
    tokenB: {
      raw: amountB,
      formatted: formatTokenAmount(amountB, Number(decimalsB)),
      decimals: Number(decimalsB),
    },
  };
}

/**
 * Main function to calculate token amounts in LP token
 */
export async function calculateLPTokenAmounts(
  config: Config
): Promise<TokenAmounts> {
  // Create provider
  const provider = new ethers.JsonRpcProvider(config.rpcUrl);

  // Determine pool type
  let poolType = config.poolType;
  if (poolType === 'auto') {
    const isKodiak = await isKodiakIsland(provider, config.lpToken);
    poolType = isKodiak ? 'kodiak-island' : 'v3';
    console.log(`Auto-detected pool type: ${poolType}`);
  }

  // Calculate based on pool type
  if (poolType === 'kodiak-island') {
    return await calculateKodiakIslandAmounts(provider, config);
  } else {
    return await calculateV3PoolAmounts(provider, config);
  }
}

/**
 * CLI entry point
 */
async function main() {
  // Load config from environment variables or use defaults
  const config: Config = {
    chainId: parseInt(process.env.CHAIN_ID || defaultConfig.chainId.toString()),
    rpcUrl: process.env.RPC_URL || defaultConfig.rpcUrl,
    tokenA: process.env.TOKEN_A || process.argv[2] || '',
    tokenB: process.env.TOKEN_B || process.argv[3] || '',
    lpToken: process.env.LP_TOKEN || process.argv[4] || '',
    poolAddress: process.env.POOL_ADDRESS || process.argv[5] || '',
    poolType: (process.env.POOL_TYPE as 'v3' | 'kodiak-island' | 'auto') || 'auto',
    // V3 specific options
    tickLower: process.env.TICK_LOWER ? parseInt(process.env.TICK_LOWER) : undefined,
    tickUpper: process.env.TICK_UPPER ? parseInt(process.env.TICK_UPPER) : undefined,
    positionNFTId: process.env.POSITION_NFT_ID ? parseInt(process.env.POSITION_NFT_ID) : undefined,
    positionManager: process.env.POSITION_MANAGER || undefined,
  };

  // Validate config
  if (!config.tokenA || !config.tokenB || !config.lpToken || !config.poolAddress) {
    console.error('Error: Missing required parameters');
    console.error('Usage:');
    console.error('  node dist/index.js <tokenA> <tokenB> <lpToken> <poolAddress>');
    console.error('Or set environment variables:');
    console.error('  TOKEN_A, TOKEN_B, LP_TOKEN, POOL_ADDRESS, RPC_URL, CHAIN_ID, POOL_TYPE');
    process.exit(1);
  }

  console.log('Configuration:');
  console.log(`  Chain ID: ${config.chainId}`);
  console.log(`  RPC URL: ${config.rpcUrl}`);
  console.log(`  Token A: ${config.tokenA}`);
  console.log(`  Token B: ${config.tokenB}`);
  console.log(`  LP Token: ${config.lpToken}`);
  console.log(`  Pool Address: ${config.poolAddress}`);
  console.log(`  Pool Type: ${config.poolType}`);
  if (config.tickLower !== undefined && config.tickUpper !== undefined) {
    console.log(`  Tick Range: [${config.tickLower}, ${config.tickUpper}]`);
  }
  if (config.positionNFTId !== undefined) {
    console.log(`  Position NFT ID: ${config.positionNFTId}`);
    if (config.positionManager) {
      console.log(`  Position Manager: ${config.positionManager}`);
    }
  }
  console.log('');

  try {
    const result = await calculateLPTokenAmounts(config);

    console.log('Results (per 1 LP token):');
    console.log(`  Token A: ${result.tokenA.formatted} (raw: ${result.tokenA.raw.toString()})`);
    console.log(`  Token B: ${result.tokenB.formatted} (raw: ${result.tokenB.raw.toString()})`);
  } catch (error) {
    console.error('Error calculating LP token amounts:', error);
    if (error instanceof Error) {
      console.error('Error message:', error.message);
    }
    process.exit(1);
  }
}

// Run if called directly
if (require.main === module) {
  main();
}
