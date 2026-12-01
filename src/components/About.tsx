import { useEffect, useState } from 'react';
import { ArrowLeft, Award, BookOpen, Heart, Users } from 'lucide-react';
import type { AssociationAchievement } from '../types';
import { useLanguage } from '../i18n/LanguageContext';

interface AboutProps {
  onBack?: () => void;
}

interface PublicSummary {
  officers?: { role: string; name: string }[];
  boardMembers?: string[];
}

export default function About({ onBack }: AboutProps) {
  const { t, isEnglish: en } = useLanguage();
  const [achievements, setAchievements] = useState<AssociationAchievement[]>([]);
  const [officers, setOfficers] = useState<PublicSummary['officers']>([]);
  const [boardMembers, setBoardMembers] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/achievements').then(response => response.ok ? response.json() : null).catch(() => null),
      fetch('/api/public/summary').then(response => response.ok ? response.json() : null).catch(() => null)
    ]).then(([achievementResult, summaryResult]) => {
      if (!active) return;
      if (achievementResult?.success && Array.isArray(achievementResult.achievements)) {
        setAchievements(achievementResult.achievements);
      }
      if (summaryResult?.success) {
        setOfficers(Array.isArray(summaryResult.officers) ? summaryResult.officers : []);
        setBoardMembers(Array.isArray(summaryResult.boardMembers) ? summaryResult.boardMembers : []);
      }
    });
    return () => { active = false; };
  }, []);

  const handleBackClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!onBack) return;
    event.preventDefault();
    onBack();
  };

  return (
    <main className="min-h-screen bg-[#F3FAF5] px-4 py-8 text-[#163327] sm:px-6">
      <article className="dim-card mx-auto max-w-3xl rounded-3xl p-6 sm:p-10">
        <a
          href="/"
          onClick={handleBackClick}
          className="mb-8 inline-flex min-h-11 items-center gap-2 rounded-xl border-[#1B4332]/20 bg-[#F3FAF5] px-4 py-2 text-sm font-bold text-[#1B4332] transition-colors hover:bg-[#D6EFD9]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{t('Balik sa portal', 'Back to portal')}</span>
        </a>

        <header className="mb-8 flex items-start gap-3">
          <div className="shrink-0 overflow-hidden rounded-full border-2 border-[#1B4332]/20 bg-white p-1 shadow-sm">
            <img
              src="/afa-logo.png"
              alt="Alegria Farmers Association logo"
              className="h-12 w-12 object-contain"
            />
          </div>
          <div>
            <p className="text-sm font-bold uppercase tracking-wide text-[#2D6A4F]">FAMS — Alegria Farmers Association</p>
            <h1 className="font-display text-3xl font-black text-[#1B4332]">
              {t('Mahitungod sa AFA', 'About AFA')}
            </h1>
            <p className="mt-1 text-sm text-[#455C50]">DOLE Reg. No. 2315 • Barangay Alegria, Tuburan, Cebu</p>
          </div>
        </header>

        <div className="space-y-7 leading-7 text-[#264136]">
          <section>
            <h2 className="mb-2 flex items-center gap-2 font-display text-xl font-black text-[#1B4332]">
              <BookOpen className="h-5 w-5" />{t('Atong kasaysayan', 'Our history')}
            </h2>
            {en ? (
              <p>Alegria Farmers Association (AFA) began as a small group of farmers in Barangay Alegria, Tuburan, Cebu. In 2000, with support from the local government and the Department of Agriculture, the association was officially registered and established to bring together farmers from Tapon, Pundok 1, Pundok 2, Lamak, and Patag 1.</p>
            ) : (
              <p>Ang Alegria Farmers Association (AFA) nagsugod isip gamay nga grupo sa mga mag-uuma sa Barangay Alegria, Tuburan, Cebu. Niadtong 2000, uban sa suporta sa lokal nga kagamhanan ug Department of Agriculture, opisyal nga natukod ug narehistro ang asosasyon aron mahiusa ang mga mag-uuma sa Tapon, Pundok 1, Pundok 2, Lamak, ug Patag 1.</p>
            )}
          </section>

          <section className="rounded-2xl border-l-4 border-[#1B4332] bg-[#F3FAF5] p-5">
            <h2 className="mb-2 font-display text-xl font-black text-[#1B4332]">{t('Atong misyon', 'Our mission')}</h2>
            <p className="italic">{t(
              'Paghatag og kasaligan, malungtaron, ug de-kalidad nga suporta sa matag mag-uuma pinaagi sa pundo, makinarya, libreng liso, ug modernong kahibalo aron masiguro ang kauswagan sa matag pamilya sa Alegria.',
              'To provide reliable, sustainable, and quality support to every farmer through funding, equipment, seeds, and modern knowledge, helping every family in Alegria prosper.'
            )}</p>
          </section>

          <section>
            <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-black text-[#1B4332]">
              <Heart className="h-5 w-5" />{t('Atong mga prinsipyo', 'Our core values')}
            </h2>
            <ul className="grid gap-3 sm:grid-cols-3">
              <li className="rounded-xl bg-[#F3FAF5] p-4"><strong>{t('Pagkahiusa', 'Unity')}</strong><p className="text-sm">{t('Usa ka pamilya, usa ka tinguha para sa tanan.', 'One community, working toward shared goals.')}</p></li>
              <li className="rounded-xl bg-[#F3FAF5] p-4"><strong>{t('Kamatinud-anon', 'Transparency')}</strong><p className="text-sm">{t('Limpyo ug bukas nga pagdumala sa kwarta ug pundo.', 'Managing money and resources honestly and openly.')}</p></li>
              <li className="rounded-xl bg-[#F3FAF5] p-4"><strong>{t('Kakugi', 'Diligence')}</strong><p className="text-sm">{t('Walay hunong nga pagpaningkamot sa yuta ug uma.', 'Working steadily to care for our land and farms.')}</p></li>
            </ul>
          </section>

          <section>
            <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-black text-[#1B4332]">
              <Award className="h-5 w-5" />{t('Mga kalampusan', 'Achievements')}
            </h2>
            {achievements.length > 0 ? (
              <div className="space-y-3">
                {[...achievements].sort((a, b) => b.year.localeCompare(a.year)).map(item => (
                  <article key={item.id} className="rounded-2xl border-[#1B4332]/10 bg-white/60 p-4">
                    <p className="text-sm font-bold text-[#2D6A4F]">{item.year}</p>
                    <h3 className="font-bold text-[#1B4332]">{en ? item.title : (item.cebTitle || item.title)}</h3>
                    <p className="text-sm">{item.description}</p>
                  </article>
                ))}
              </div>
            ) : (
              <p>{t('Wala pay gipatik nga pasidungog o kalampusan ang asosasyon.', 'The association has not published any achievements yet.')}</p>
            )}
          </section>

          <section>
            <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-black text-[#1B4332]">
              <Users className="h-5 w-5" />{t('Mga opisyales ug lupon', 'Officers and board')}
            </h2>
            {officers && officers.length > 0 ? (
              <ul className="grid gap-2 sm:grid-cols-2">
                {officers.map((officer, index) => <li key={`${officer.role}-${index}`} className="rounded-xl bg-[#F3FAF5] p-3"><strong>{officer.role}</strong><span className="block">{officer.name}</span></li>)}
              </ul>
            ) : (
              <p>{t('Nagkarga sa listahan sa mga opisyales...', 'Officer roster is not available right now.')}</p>
            )}
            {boardMembers.length > 0 && <p className="mt-3 text-sm"><strong>{t('Lupon sa mga Direktor:', 'Board of Directors:')}</strong> {boardMembers.join(', ')}</p>}
          </section>
        </div>
      </article>
    </main>
  );
}
