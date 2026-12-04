import { describe, expect, it } from 'vitest';
import { buildGuidedInquiryMessage } from './guidedInquiry';

describe('buildGuidedInquiryMessage', () => {
  it('includes the request and all supplied optional details', () => {
    expect(buildGuidedInquiryMessage({
      recipientName: 'Ada',
      listingTitle: 'Handwoven Kente',
      request: 'A fitted jacket',
      inspiration: 'Deep blue with gold trim',
      timing: 'Before 20 June',
      budget: 'About $150',
    })).toBe([
      "Hi Ada, I'd like to discuss a request.",
      "I'm asking about: Handwoven Kente",
      "What I'm looking for: A fitted jacket",
      'Design or inspiration: Deep blue with gold trim',
      'Preferred timing: Before 20 June',
      'Approximate budget: About $150',
      'Could you let me know whether you can help with this?',
    ].join('\n'));
  });

  it('omits empty optional details and falls back when the recipient name is blank', () => {
    expect(buildGuidedInquiryMessage({
      recipientName: ' ',
      request: '  A simple dress  ',
      inspiration: ' ',
      timing: '',
      budget: '',
    })).toBe([
      "Hi there, I'd like to discuss a request.",
      "What I'm looking for: A simple dress",
      'Could you let me know whether you can help with this?',
    ].join('\n'));
  });
});
