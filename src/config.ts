export interface Config {
  chainId: number;
  rpcUrl: string;
  tokenA: string;
  tokenB: string;
  lpToken: string;
  poolAddress: string;
  poolType?: 'v3' | 'kodiak-island' | 'auto';
  // V3 Pool specific - for accurate calculations
  tickLower?: number; // Optional: lower tick of the position
  tickUpper?: number; // Optional: upper tick of the position
  positionNFTId?: number; // Optional: NFT token ID if LP token is an NFT position
  positionManager?: string; // Optional: address of the position manager contract
}

export const defaultConfig: Config = {
  chainId: 80094, // Berachain mainnet
  rpcUrl: process.env.RPC_URL || 'https://rpc.berachain.com',
  tokenA: '',
  tokenB: '',
  lpToken: '',
  poolAddress: '',
  poolType: 'auto', // auto-detect
};
