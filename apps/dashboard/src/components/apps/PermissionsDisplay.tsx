import React from 'react';

interface PermissionsDisplayProps {
  permissions?: string[];
}

/**
 * PermissionsDisplay Component
 * 
 * Displays the permissions required by an app.
 */
export const PermissionsDisplay: React.FC<PermissionsDisplayProps> = ({ permissions = [] }) => {
  return (
    <div className="space-y-4">
      <h3 className="font-semibold">Permissions</h3>
      {permissions.length > 0 ? (
        <ul className="space-y-2">
          {permissions.map((permission, index) => (
            <li key={index} className="flex items-center gap-2 text-sm">
              <span className="text-primary">✓</span>
              <span>{permission}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          No permissions required.
        </p>
      )}
    </div>
  );
};


