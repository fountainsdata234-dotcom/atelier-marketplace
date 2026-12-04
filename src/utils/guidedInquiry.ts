export interface GuidedInquiryDetails {
  recipientName: string;
  listingTitle?: string;
  request: string;
  inspiration?: string;
  timing?: string;
  budget?: string;
}

export function buildGuidedInquiryMessage(details: GuidedInquiryDetails): string {
  const lines = [
    `Hi ${details.recipientName.trim() || 'there'}, I'd like to discuss a request.`,
  ];
  const listingTitle = details.listingTitle?.trim();
  if (listingTitle) lines.push(`I'm asking about: ${listingTitle}`);
  lines.push(`What I'm looking for: ${details.request.trim()}`);
  if (details.inspiration?.trim()) lines.push(`Design or inspiration: ${details.inspiration.trim()}`);
  if (details.timing?.trim()) lines.push(`Preferred timing: ${details.timing.trim()}`);
  if (details.budget?.trim()) lines.push(`Approximate budget: ${details.budget.trim()}`);
  lines.push(
    'Could you let me know whether you can help with this?',
  );
  return lines.join('\n');
}
