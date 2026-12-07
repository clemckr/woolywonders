import type { PatternId } from "@woolywonders/core";

import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { Button } from "#/components/button.tsx";

/**
 * Follows a Pattern from its own page, as a draft: Progress is not saved. Following it inside a
 * Project, with its Progress kept, starts from the Project's page.
 */
export const FollowPattern = ({ pattern }: { pattern: { id: PatternId } }) => {
  const { t } = useTranslation();
  return (
    <Button
      icon="play"
      render={<Link to="/patterns/$patternId/focus" params={{ patternId: pattern.id }} />}
      nativeButton={false}
    >
      {t("projects.detail.follow")}
    </Button>
  );
};
