import { describe, expect, it, vi } from 'vitest';
import {
  fulfillPostSlotPayment,
  type PostSlotRpc,
} from './postSlotFulfillment.js';

describe('post slot payment fulfillment', () => {
  it('uses the atomic fulfillment RPC and returns the resulting balance', async () => {
    const rpc = vi.fn<PostSlotRpc>().mockResolvedValue({ data: 23, error: null });
    const providerData = { status: 'success', amount: 15_000 };

    await expect(fulfillPostSlotPayment(rpc, 'FABS-POST-SLOT-test', providerData)).resolves.toBe(23);
    expect(rpc).toHaveBeenCalledWith('activate_post_slot_payment', {
      p_reference: 'FABS-POST-SLOT-test',
      p_provider_data: providerData,
    });
  });

  it('surfaces database errors instead of treating fulfillment as successful', async () => {
    const error = { message: 'Database unavailable' };
    const rpc = vi.fn<PostSlotRpc>().mockResolvedValue({ data: null, error });

    await expect(fulfillPostSlotPayment(rpc, 'FABS-POST-SLOT-test')).rejects.toBe(error);
  });

  it('rejects invalid balances from the fulfillment RPC', async () => {
    const rpc = vi.fn<PostSlotRpc>().mockResolvedValue({ data: -1, error: null });

    await expect(fulfillPostSlotPayment(rpc, 'FABS-POST-SLOT-test')).rejects.toThrow('invalid slot count');
  });
});
