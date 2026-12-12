import { useLanguage } from "../context/language-context-instance";
import { LegalPageLayout, LegalSection } from "../components/legal-page-layout";

const sections = ["platform", "emergency", "centers", "catalog", "safety", "liability", "accounts"];

export function TermsPage() {
  const { t } = useLanguage();
  return (
    <LegalPageLayout title={t("legal.terms.title")} lead={t("legal.terms.lead")}>
      {sections.map((section) => (
        <LegalSection key={section} title={t(`legal.terms.${section}.title`)}>
          {t(`legal.terms.${section}.body`)}
        </LegalSection>
      ))}
    </LegalPageLayout>
  );
}

export default TermsPage;
