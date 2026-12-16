import {getCache} from '@vercel/functions';
import {createPairHandler} from '../server/pair.js';

export default createPairHandler({
  cache: () => getCache({namespace: 'yawn-network-pair-v1'})
});
