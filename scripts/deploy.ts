import hre from 'hardhat';
import { Logger } from 'logger-chain';

const JAN_1ST_2030 = 1893456000;

const logger = new Logger();

async function deploy() {
    await hre.viem.getWalletClients();
    const Lock = await hre.viem.deployContract('Lock', [JAN_1ST_2030]);

    logger.debug(`Deployed Lock ${Lock.address}`);
}

deploy();
