import { lazy, type ComponentType } from "react";

/**
 * A screen that is downloaded the first time it is shown. After a new release the old file names are gone,
 * so a failed download reloads the page once to pick up the new ones.
 */
export default function screen<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() =>
    load().then(
      (m) => {
        sessionStorage.removeItem("screen-reload");
        return m;
      },
      (e) => {
        if (sessionStorage.getItem("screen-reload")) throw e;
        sessionStorage.setItem("screen-reload", "1");
        location.reload();
        return new Promise<never>(() => {});
      },
    ),
  );
}
