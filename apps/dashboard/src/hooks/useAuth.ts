import { useEffect, useState } from 'react';

interface User {
  id?: string;
  email?: string;
  name?: string;
  workspace_id?: string;
}

interface UseAuthReturn {
  user: User | null;
  isAuthenticated: boolean;
  loading: boolean;
}

export const useAuth = (): UseAuthReturn => {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Check if user is authenticated by looking for token in localStorage
    const token = localStorage.getItem('genofx:token');
    const email = localStorage.getItem('genofx:email');
    const username = localStorage.getItem('genofx:username');
    const workspaceId = localStorage.getItem('genofx:workspaceId');

    if (token) {
      setIsAuthenticated(true);
      setUser({
        email: email || undefined,
        name: username || undefined,
        workspace_id: workspaceId || undefined,
      });
    } else {
      setIsAuthenticated(false);
      setUser(null);
    }

    setLoading(false);
  }, []);

  return { user, isAuthenticated, loading };
};
