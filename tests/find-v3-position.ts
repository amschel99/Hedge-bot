import { ethers } from 'ethers';

/**
 * Helper script to find V3 positions and wrapper contracts
 * This helps you discover what LP tokens/positions exist for a pool
 */

const UNISWAP_V3_POOL_ABI = [
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function liquidity() view returns (uint128)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
];

const UNISWAP_V3_NFT_POSITION_MANAGER_ABI = [
  'function balanceOf(address owner) view returns (uint256)',
  'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
  'function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)',
];

const ERC20_ABI = [
  'function totalSupply() view returns (uint256)',
  'function symbol() view returns (string)',
  'function name() view returns (string)',
];

async function findV3Positions() {
  const poolAddress = process.argv[2] || '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640'; // WETH/USDC
  const ownerAddress = process.argv[3]; // Optional: specific owner address
  const positionManager = process.argv[4] || '0xC36442b4a4522E871399CD717aBDD847Ab11FE88'; // Uniswap V3 Position Manager
  const rpcUrl = process.env.RPC_URL || 'https://eth.llamarpc.com';
  const chainId = 1; // Ethereum mainnet

  console.log('🔍 Finding V3 Positions and Wrappers');
  console.log('==========================================\n');
  console.log(`Pool Address: ${poolAddress}`);
  console.log(`Position Manager: ${positionManager}`);
  console.log(`RPC URL: ${rpcUrl}`);
  console.log('');

  const provider = new ethers.JsonRpcProvider(rpcUrl);

  try {
    // Get pool info
    const poolContract = new ethers.Contract(poolAddress, UNISWAP_V3_POOL_ABI, provider);
    const [token0, token1] = await Promise.all([
      poolContract.token0(),
      poolContract.token1(),
    ]);

    console.log('Pool Info:');
    console.log(`  Token 0: ${token0}`);
    console.log(`  Token 1: ${token1}`);
    console.log('');

    // If owner address provided, find their NFT positions
    if (ownerAddress) {
      console.log(`Finding NFT positions for owner: ${ownerAddress}\n`);
      const positionManagerContract = new ethers.Contract(
        positionManager,
        UNISWAP_V3_NFT_POSITION_MANAGER_ABI,
        provider
      );

      try {
        const balance = await positionManagerContract.balanceOf(ownerAddress);
        console.log(`Found ${balance} NFT positions for this owner\n`);

        if (balance > 0n) {
          console.log('NFT Positions:');
          for (let i = 0; i < Number(balance) && i < 10; i++) {
            try {
              const tokenId = await positionManagerContract.tokenOfOwnerByIndex(ownerAddress, i);
              const position = await positionManagerContract.positions(tokenId);
              
              // Check if this position is for our pool
              const positionPool = await getPoolAddress(
                position.token0,
                position.token1,
                position.fee,
                provider
              );

              if (positionPool.toLowerCase() === poolAddress.toLowerCase()) {
                console.log(`\n  NFT Token ID: ${tokenId}`);
                console.log(`    Tick Lower: ${position.tickLower}`);
                console.log(`    Tick Upper: ${position.tickUpper}`);
                console.log(`    Liquidity: ${position.liquidity}`);
                console.log(`    Fee Tier: ${position.fee / 10000}%`);
                console.log(`    ✅ This position matches the pool!`);
                console.log(`    Use: POSITION_NFT_ID=${tokenId} npm run test:v3`);
              }
            } catch (error) {
              // Skip errors
            }
          }
        }
      } catch (error) {
        console.warn(`Could not query NFT positions: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }

    console.log('\n💡 How to use:');
    console.log('─────────────────────────────────────');
    console.log('1. For NFT positions:');
    console.log('   - Find your NFT token ID from Uniswap interface or by querying position manager');
    console.log('   - Run: POSITION_NFT_ID=<token_id> npm run test:v3');
    console.log('');
    console.log('2. For ERC20 wrapper contracts:');
    console.log('   - Wrapper contracts are separate deployments (e.g., Arrakis, Gamma, etc.)');
    console.log('   - Find the wrapper address from the protocol\'s interface or documentation');
    console.log('   - Run: LP_TOKEN=<wrapper_address> npm run test:v3');
    console.log('');
    console.log('3. If you have tick range:');
    console.log('   - Run: TICK_LOWER=<lower> TICK_UPPER=<upper> LP_TOKEN=<pool_or_wrapper> npm run test:v3');
    console.log('');
    console.log('Note: The pool address alone doesn\'t tell us which specific position to analyze.');
    console.log('A pool can have thousands of positions with different tick ranges and owners.');

  } catch (error) {
    console.error('❌ Error:', error);
    if (error instanceof Error) {
      console.error('Error message:', error.message);
    }
    process.exit(1);
  }
}

// Helper to get pool address from token0, token1, fee
async function getPoolAddress(
  token0: string,
  token1: string,
  fee: bigint,
  provider: ethers.Provider
): Promise<string> {
  // Uniswap V3 Factory address
  const FACTORY_ADDRESS = '0x1F98431c8aD98523631AE4a59f267346ea31F984';
  const FACTORY_ABI = [
    'function getPool(address tokenA, address tokenB, uint24 fee) view returns (address pool)',
  ];

  const factory = new ethers.Contract(FACTORY_ADDRESS, FACTORY_ABI, provider);
  return await factory.getPool(token0, token1, fee);
}

findV3Positions();
