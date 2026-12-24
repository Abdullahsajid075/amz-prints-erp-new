import { useSyncExternalStore } from 'react';

/** Below this width the ERP uses its phone layout. Keep in step with styles/phone.css. */
export const PHONE_QUERY = '(max-width: 767px)';

const query = window.matchMedia(PHONE_QUERY);
const subscribe = (onChange) => {
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

export const useIsPhone = () => useSyncExternalStore(subscribe, () => query.matches);
