export type PostSlotRpc = (
  functionName: string,
  args: Record<string, unknown>,
) => PromiseLike<{
  data: unknown;
  error: { message: string } | null;
}>;

export const fulfillPostSlotPayment = async (
  rpc: PostSlotRpc,
  reference: string,
  providerData: Record<string, unknown> = {},
): Promise<number> => {
  const { data, error } = await rpc('activate_post_slot_payment', {
    p_reference: reference,
    p_provider_data: providerData,
  });

  if (error) throw error;
  if (typeof data !== 'number' || !Number.isInteger(data) || data < 0) {
    throw new Error('Post slot fulfillment returned an invalid slot count.');
  }

  return data;
};
