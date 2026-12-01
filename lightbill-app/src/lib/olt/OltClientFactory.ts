import { OltDevice } from '@prisma/client';
import { OltClient } from './types';
import { SimulationOltClient } from './drivers/SimulationOltClient';
import { ZteOltClient } from './drivers/ZteOltClient';
import { HuaweiOltClient } from './drivers/HuaweiOltClient';
import { VsolOltClient } from './drivers/VsolOltClient';
import { decrypt } from '../crypto';
import { withOltValidation } from './validate';

export function getOltClient(olt: OltDevice): OltClient {
  return withOltValidation(createDriver(olt));
}

function createDriver(olt: OltDevice): OltClient {
  const decryptedPassword = decrypt(olt.password);
  const decryptedEnablePass = olt.enablePass ? decrypt(olt.enablePass) : undefined;
  const decryptedUsername = decrypt(olt.username);
  const decryptedAgentToken = olt.agentToken ? decrypt(olt.agentToken) : undefined;

  const config = {
    host: olt.host,
    port: olt.port,
    username: decryptedUsername || olt.username, // fallback if username wasn't encrypted
    password: decryptedPassword,
    enablePass: decryptedEnablePass,
    protocol: olt.protocol,
    connectMode: olt.connectMode,
    agentUrl: olt.agentUrl || undefined,
    agentToken: decryptedAgentToken,
  };

  switch (olt.vendor.toLowerCase()) {
    case 'simulation':
      return new SimulationOltClient();
    case 'zte':
      return new ZteOltClient(config);
    case 'huawei':
      return new HuaweiOltClient(config);
    case 'vsol':
      return new VsolOltClient(config);
    default:
      throw new Error(`Unsupported OLT vendor: ${olt.vendor}`);
  }
}
