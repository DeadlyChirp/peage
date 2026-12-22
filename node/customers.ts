/** The fictional customer server on its own, as the example behind the gateway: node node/customers.ts */
import { MemoryStore } from '../src/core/store.ts';
import { CustomerFile } from '../src/demo/customers.ts';
import { customerServer } from '../src/demo/server.ts';
import { listen } from './http.ts';

const store = new MemoryStore();
new CustomerFile(store).fill();
const { port } = await listen(customerServer(store), Number(process.env.PORT ?? 8843), process.env.HOST ?? '127.0.0.1');
console.log(`fictional customers on port ${port}`);
