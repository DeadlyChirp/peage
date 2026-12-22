import { newSigner } from '../src/core/audit.ts';
import { MemoryStore } from '../src/core/store.ts';
import { Sandbox } from '../src/demo/sandbox.ts';
import { randomId } from '../src/gateway/gateway.ts';
import type { Address, Refusal } from './booth.ts';

/** The whole server side, in the page: used when the free plan has no room left, and labelled as such. */
export async function openLocal(why: Refusal): Promise<Address> {
  const [id, ownerKey] = [randomId(), randomId()];
  const signer = await newSigner();
  const sandbox = new Sandbox({ id, store: new MemoryStore(), sign: signer.sign, origin: location.origin });
  await sandbox.open(ownerKey);
  return { id, ownerKey, publicKey: signer.publicKey, local: why, send: (request) => sandbox.fetch(request) };
}
