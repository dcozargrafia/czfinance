import { m } from '#/shared/i18n';

/**
 * The `head` of a route: what the tab, the history and a screen reader call the page. It takes the
 * message, not its text, so it reads the language of the moment. A page about one thing of the user
 * (an account) says its section: a title is seen on a shared screen and stays in the history.
 */
export const pageTitle = (title: () => string) => () => ({
  meta: [{ title: `${title()} - ${m.app_name()}` }],
});
