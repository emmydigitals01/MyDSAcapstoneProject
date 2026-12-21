import { useEffect, useMemo, useState } from "react";
import { listEvents } from "../lib/api.js";

export function useEvents({
  q,
  city,
  from,
  to,
  maxPriceCents,
  onlyAvailable,
  sort,
}) {
  const criteria = useMemo(
    () => ({ q, city, from, to, maxPriceCents, onlyAvailable, sort }),
    [q, city, from, to, maxPriceCents, onlyAvailable, sort],
  );
  const key = JSON.stringify(criteria);
  const [requestVersion, setRequestVersion] = useState(0);
  const [result, setResult] = useState({
    key: null,
    events: [],
    loading: true,
    error: null,
  });

  useEffect(() => {
    let active = true;
    listEvents(criteria).then(
      (events) => {
        if (active) setResult({ key, events, loading: false, error: null });
      },
      (error) => {
        if (active) setResult({ key, events: [], loading: false, error });
      },
    );

    return () => {
      active = false;
    };
  }, [criteria, key, requestVersion]);

  return {
    ...(result.key === key
      ? result
      : { key, events: [], loading: true, error: null }),
    refetch: () => setRequestVersion((version) => version + 1),
  };
}
