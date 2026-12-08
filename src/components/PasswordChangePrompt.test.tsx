import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import PasswordChangePrompt from './PasswordChangePrompt';
import { User } from '../types';

const sampleMember: User = {
  id: 'u-mem-1',
  username: 'roberto.delacruz',
  name: 'Roberto Dela Cruz',
  role: 'Member',
  isApproved: true,
  mustChangePassword: true,
};

describe('PasswordChangePrompt', () => {
  it('renders show/hide password toggle buttons for both new password and confirmation fields', () => {
    const html = renderToStaticMarkup(
      <PasswordChangePrompt
        user={sampleMember}
        forced={true}
        onSubmit={vi.fn()}
      />
    );

    expect(html).toContain('id="new-password-input"');
    expect(html).toContain('id="confirm-password-input"');
    expect(html).toContain('aria-label="Show new password"');
    expect(html).toContain('aria-label="Show confirm password"');
  });
});
