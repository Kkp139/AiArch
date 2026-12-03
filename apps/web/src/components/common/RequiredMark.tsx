import React from 'react';

/**
 * Standard light-red required field asterisk indicator.
 */
export const RequiredMark: React.FC = () => (
  <span style={{ color: '#EF4444', marginLeft: '2px', fontWeight: 600 }} aria-hidden="true">
    *
  </span>
);
