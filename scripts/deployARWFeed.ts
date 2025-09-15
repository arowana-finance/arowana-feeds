import hre from 'hardhat';
import {
    type Address,
    type Hex,
    type WalletClient,
    encodeFunctionData,
    getContract,
    parseGwei,
    zeroAddress,
} from 'viem';
import { Logger } from 'logger-chain';

const ARW_SYMBOL = 'ARW';
const ARW_ADDRESS = zeroAddress;

const CHAINLINK_ROUTER = '0x234a5fb5Bd614a7AA2FfAB244D603abFA0Ac5C5C';
const UPKEEP_INTERVAL = 60;
const UPKEEP_RATE_INTERVAL = 3600;
const UPKEEP_RATE_CAP = 2;

const MAX_BASE_GAS_PRICE = parseGwei('1');
const UPDATE_INTERVAL = 3600;

const logger = new Logger();

async function logDeploy(name: string, address: Address) {
    logger.debug('Deploy', `${name}: ${address}`);
}

async function logTx(name: string, txHashPromise: Promise<Hex>) {
    const publicClient = await hre.viem.getPublicClient();
    const hash = await txHashPromise;
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    logger.debug('Tx', `${name} (hash: ${receipt.transactionHash})`);
}

async function deployPriceFeed(owner: WalletClient) {
    const arwFeedImplementation = await hre.viem.deployContract('ARWFeed', []);
    await logDeploy('ARWFeedImplementation', arwFeedImplementation.address);

    const arwFeedProxy = await hre.viem.deployContract('InitializableProxy', []);
    await logDeploy('ARWFeedProxy', arwFeedProxy.address);

    const arwFeed = getContract({
        address: arwFeedProxy.address,
        abi: arwFeedImplementation.abi,
        client: owner,
    });

    const initData = encodeFunctionData({
        abi: arwFeedImplementation.abi,
        functionName: 'initializeARWFeedInfo',
        args: [
            owner.account!.address,
            ARW_ADDRESS,
            `${ARW_SYMBOL} / USD`,
            CHAINLINK_ROUTER,
            zeroAddress,
            BigInt(UPKEEP_INTERVAL),
            BigInt(UPKEEP_RATE_INTERVAL),
            BigInt(UPKEEP_RATE_CAP),
            BigInt(MAX_BASE_GAS_PRICE),
            BigInt(UPDATE_INTERVAL),
        ],
    });

    await logTx(
        'Initialize Price Feed',
        arwFeedProxy.write.initializeProxy([
            `${ARW_SYMBOL} Price Feed`,
            owner.account!.address,
            arwFeedImplementation.address,
            initData,
        ]),
    );

    return {
        arwFeed,
        arwFeedImplementation,
    };
}

async function deploy() {
    const wallets = await hre.viem.getWalletClients();
    const [owner] = wallets;

    const { arwFeed, arwFeedImplementation } = await deployPriceFeed(owner);

    console.log({
        arwFeed: arwFeed.address,
        arwFeedImplementation: arwFeedImplementation.address,
    });
}

deploy();
