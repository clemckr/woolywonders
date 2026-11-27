import { Popover } from "@base-ui/react/popover";
import { useTranslation } from "react-i18next";

import { AccountPanel } from "#/components/account-panel.tsx";
import { Icon } from "#/components/icon.tsx";
import { useAuth } from "#/core/auth/use-auth.ts";

import styles from "./account-menu.module.css";

/** Foot of the rail / sidebar: the user's initial (rail) or email (sidebar) opens the account panel. */
export const AccountMenu = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const email = user?.email ?? "";

  return (
    <Popover.Root>
      <Popover.Trigger className={styles.trigger} aria-label={t("nav.accountMenu")}>
        <span className={styles.avatar} aria-hidden="true">
          {email.charAt(0).toUpperCase() || <Icon name="account" size={20} />}
        </span>
        <span className={styles.email}>{email}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="start" sideOffset={8}>
          <Popover.Popup className={styles.popup}>
            <AccountPanel />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
};
