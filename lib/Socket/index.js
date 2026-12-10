import { DEFAULT_CONNECTION_CONFIG } from '../Defaults/index.js';
import { makeAIGroupsSocket } from './aigroups.js';
import { makeCommunitiesSocket } from './communities.js';
import { makeGraphQLSocket } from './graphql.js';
import { makeInteropSocket } from './interop.js';
import { makeManagedAccountSocket } from './managed-account.js';
import { makeRegistrationSocket } from './registration.js';
import { makeUsernameSocket } from './username.js';
import { attachDreadFeatures, patchConnectionConfig } from '../dread-features.js';
// export the last socket layer
const makeWASocket = (config) => {
    const newConfig = {
        ...DEFAULT_CONNECTION_CONFIG,
        ...patchConnectionConfig(config)
    };
    const sock = makeAIGroupsSocket(makeCommunitiesSocket(newConfig));
    const usernameSocket = makeUsernameSocket(sock);
    const interopSocket = makeInteropSocket(usernameSocket);
    const registrationSocket = makeRegistrationSocket(interopSocket);
    const managedAccountSocket = makeManagedAccountSocket(registrationSocket);
    return attachDreadFeatures(makeGraphQLSocket(managedAccountSocket, config));
};
export default makeWASocket;
//# sourceMappingURL=index.js.map
