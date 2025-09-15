import hre from 'hardhat';
import process from 'process';
import { readFile } from 'fs/promises';
import {
    simulateScript,
    buildRequestCBOR,
    ReturnType,
    decodeResult,
    Location,
    CodeLanguage,
} from '@chainlink/functions-toolkit';
import { Address, hexToBytes } from 'viem';

const CONSUMER_ADDRESS = process.env.CONSUMER_ADDRESS || '0x52bCA4564b47F8ae73fAD78db32dC3BEA3e5D1c3';
const SUBSCRIPTION_ID = Number(process.env.SUBSCRIPTION_ID || 395);

const gasLimit = 300000;

interface ChainlinkConfig {
    routerAddress: string;
    explorerUrl: string;
    donID: string;
}

const networkConfigs: Record<number, ChainlinkConfig> = {
    [421614]: {
        routerAddress: '0x234a5fb5Bd614a7AA2FfAB244D603abFA0Ac5C5C',
        explorerUrl: 'https://sepolia.arbiscan.io',
        donID: '0x66756e2d617262697472756d2d7365706f6c69612d3100000000000000000000',
    },
};

async function updateRequest() {
    const [owner] = await hre.viem.getWalletClients();

    const chainId = Number(await owner.getChainId());

    const { donID, explorerUrl } = networkConfigs[chainId];

    const source = await readFile('./deno/source.js', { encoding: 'utf8' });

    ///////// START SIMULATION ////////////

    console.log('Start simulation...');

    const response = await simulateScript({
        source,
        args: [],
        bytesArgs: [], // bytesArgs - arguments can be encoded off-chain to bytes.
        //secrets: secrets,
    });

    console.log('Simulation result', response);
    const { errorString, responseBytesHexstring } = response;
    if (errorString) {
        console.log(`❌ Error during simulation: `, errorString);
    } else {
        const returnType = ReturnType.uint256;
        if (responseBytesHexstring && hexToBytes(responseBytesHexstring as `0x${string}`).length) {
            const decodedResponse = decodeResult(responseBytesHexstring, returnType);
            console.log(`✅ Decoded response to ${returnType}: `, decodedResponse);
        }
    }

    //////// MAKE REQUEST ////////
    console.log('\nMake request...');

    const automatedFunctionsConsumer = await hre.viem.getContractAt(
        'BaseFunctionsConsumer',
        CONSUMER_ADDRESS as Address,
        { client: { wallet: owner } },
    );

    // Encode request

    const functionsRequestBytesHexString = buildRequestCBOR({
        codeLocation: Location.Inline,
        codeLanguage: CodeLanguage.JavaScript,
        source,
        args: [],
        bytesArgs: [],
    });

    console.log('Request CBOR (hex):', functionsRequestBytesHexString);
    console.log(`DON ID: ${donID}`);
    console.log(`Subscription ID: ${SUBSCRIPTION_ID}`);

    // Send request transaction
    const transaction = await automatedFunctionsConsumer.write.updateRequest([
        functionsRequestBytesHexString,
        SUBSCRIPTION_ID,
        gasLimit,
        donID,
    ]);

    // Log transaction details
    console.log(
        `\n✅ Automated Functions request settings updated! Transaction hash ${transaction} - Check the explorer ${explorerUrl}/tx/${transaction}`,
    );
}

updateRequest();
