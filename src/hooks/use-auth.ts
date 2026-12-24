import { useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { getSupabaseClient, isSupabaseConfigured } from "@/integrations/supabase/client";

export function useAuth() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);

  useEffect(() => {
    let mounted = true;
    let unsubscribe = () => {};
    void getSupabaseClient()
      .then((client) => {
        if (!mounted) return;
        if (!client) {
          setSession(null);
          setLoading(false);
          return;
        }
        const { data } = client.auth.onAuthStateChange((_event, nextSession) => {
          setSession(nextSession);
          setLoading(false);
        });
        unsubscribe = () => data.subscription.unsubscribe();
        return client.auth.getSession().then(({ data }) => {
          if (mounted) setSession(data.session);
        });
      })
      .catch(() => {
        if (mounted) setSession(null);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  return {
    session,
    user: session?.user ?? null,
    loading,
    authAvailable: isSupabaseConfigured,
  } as {
    session: Session | null;
    user: User | null;
    loading: boolean;
    authAvailable: boolean;
  };
}
