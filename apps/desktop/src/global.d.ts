import type {CrewsyncApi} from '../electron/preload';
declare global {
  interface Window {
    crewsync: CrewsyncApi;
  }
}
export {};
