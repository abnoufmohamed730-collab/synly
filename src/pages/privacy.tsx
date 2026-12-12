import { useLanguage } from "../context/language-context-instance";
import { LegalPageLayout, LegalSection } from "../components/legal-page-layout";

const sections = ["collection", "location", "use", "storage", "sharing", "retention", "contact"];

export function PrivacyPage() {
  const { t } = useLanguage();
  return (
    <LegalPageLayout title={t("legal.privacy.title")} lead={t("legal.privacy.lead")}>
      {sections.map((section) => (
        <LegalSection key={section} title={t(`legal.privacy.${section}.title`)}>
          {t(`legal.privacy.${section}.body`)}
        </LegalSection>
      ))}
    </LegalPageLayout>
  );
}

export default PrivacyPage;
