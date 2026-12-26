import React from "react";
import { ArrowLeft } from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";

/** Content of the page: one entry per topic. */
const TOPICS: { title: string; points: string[] }[] = [
  {
    title: "Sources",
    points: [
      "Cours, volumes, comptes, actionnaires et dividendes : Sika Finance. Composition de l'indice, secteurs et bulletins officiels (BOC) : brvm.org.",
      "Certains comptes sont saisis par un opérateur à partir de documents officiels. Une saisie prime sur l'import ; un écart de plus de 1 % est conservé et signalé à l'opérateur.",
      "Sur la fiche d'un titre, une étiquette indique l'origine de chaque valeur : Sika, saisie, calcul ou montant ajusté.",
    ],
  },
  {
    title: "Mises à jour",
    points: [
      "Les cours sont relevés chaque nuit, après la séance, et sur demande avec le bouton « Actualiser ». La date affichée est celle de la séance.",
      "Les comptes et les dividendes sont relus par lots de cinq titres par nuit : un tour complet prend environ six jours.",
    ],
  },
  {
    title: "Cours et performances",
    points: [
      "Les clôtures sont ajustées des fractionnements. Les performances ne comprennent pas les dividendes, sauf la ligne « Dividendes réinvestis », qui suppose chaque dividende net réinvesti au cours du jour de son détachement, sans frais.",
      "Une période que l'historique ne couvre pas entièrement n'est pas affichée. Le BRVM 30 n'existe que depuis janvier 2023.",
      "La variation des indices et des secteurs porte sur une séance : dernière clôture comparée à la clôture précédente. Celle d'un secteur est calculée sur ses titres du BRVM 30, pondérés par leur capitalisation ; ce n'est pas l'indice sectoriel officiel.",
      "La volatilité, la pire baisse et la part de séances sans échange portent sur un an au plus ; le nombre de séances utilisées est indiqué.",
    ],
  },
  {
    title: "Simulateur de placement",
    points: [
      "Il rejoue des achats sur les clôtures passées, ajustées des fractionnements. Chaque titre reçoit sa part de chaque versement, sans rééquilibrage ; les achats se font en actions entières, à la clôture de la première séance où le titre est échangé, frais compris. Le reste demeure en liquidités.",
      "Un dividende net est compté le jour de son détachement, un peu avant son paiement réel. Si un montant de la période est inconnu ou à vérifier, aucun dividende de ce titre n'est compté et la page le signale.",
      "Le BRVM 30 reçoit les mêmes versements, sans frais ni dividendes : la comparaison avantage donc un placement qui en a touché.",
      "Les scénarios démarrent le même placement chaque mois de l'historique, sur 1 à 3 ans. Le cas médian est une période réelle, au milieu du classement. En dessous de 12 périodes, rien n'est affiché.",
      "Les titres étudiés sont ceux de l'indice aujourd'hui : ceux qui en sont sortis après une mauvaise période n'y figurent pas, ce qui embellit les résultats passés.",
    ],
  },
  {
    title: "Dividendes",
    points: [
      "Les montants sont nets et ramenés à la base actuelle des titres. Sika publie parfois un montant brut : il n'est converti que si le taux de retenue est connu, sinon il est marqué « à vérifier ».",
      "Le rendement rapporte le dernier dividende au cours actuel. Il décrit le passé et ne prévoit pas le prochain dividende.",
    ],
  },
  {
    title: "Ratios",
    points: [
      "Ils sont calculés sur le dernier exercice annuel disponible ; ceux qui dépendent du marché (PER, P/B, rendement) utilisent le cours actuel.",
      "Une donnée absente reste « non renseignée » : elle n'est jamais remplacée par zéro ni estimée. Un ratio sans signification, comme le PER d'une société en perte, n'est pas affiché.",
      "Chaque secteur a sa propre grille : une banque n'est pas jugée sur les mêmes ratios qu'un opérateur télécom.",
      "La complétude mesure la part des informations attendues qui sont disponibles. Elle ne juge pas la société.",
    ],
  },
  {
    title: "Comparaison au secteur",
    points: [
      "Chaque ratio est comparé à la médiane des valeurs du même secteur dans le BRVM 30, à partir de 3 sociétés. Les exercices comparés peuvent différer d'une société à l'autre.",
      "Il n'y a pas de note globale : les secteurs comptent trop peu de sociétés pour un classement fiable.",
    ],
  },
  {
    title: "Textes produits par une IA",
    points: [
      "Les analyses de bulletins sont rédigées par une IA à partir du PDF officiel, qui fait foi. La présentation d'une société vient de Sika Finance ou, à défaut, d'une IA qui cite ses sources.",
      "Les profils qualitatifs ne sont publiés qu'après validation par un opérateur. Le résumé « En bref » est écrit par des règles, sans IA.",
    ],
  },
  {
    title: "Limites",
    points: [
      "Les pages de Sika Finance peuvent contenir des erreurs ou changer de présentation. En cas de doute, reportez-vous aux documents de la société et de la BRVM.",
      "Le simulateur de valorisation dépend entièrement des hypothèses choisies.",
      "Ces informations sont indicatives et ne constituent pas un conseil en investissement.",
    ],
  },
];

/** Page /methodologie: sources, calculations and limits of the published figures. */
export const MethodologyPage: React.FC = () => {
  React.useEffect(() => {
    document.title = "Méthodologie | Suivi BRVM 30";
  }, []);
  return (
    <div className="min-h-screen bg-paper text-ink font-sans antialiased pb-12">
      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 space-y-5">
        <div className="flex items-center justify-between gap-2 font-mono text-xs">
          <a href="/" className="inline-flex min-h-[44px] items-center gap-1 underline hover:no-underline">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Retour au tableau
          </a>
          <ThemeToggle />
        </div>
        <h1 className="text-2xl font-black uppercase">Méthodologie</h1>
        <p>D'où viennent les chiffres, comment ils sont calculés et ce qu'ils ne disent pas.</p>
        {TOPICS.map((topic) => (
          <section key={topic.title} className="bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] p-4 sm:p-5 space-y-2">
            <h2 className="text-sm font-black uppercase tracking-wider">{topic.title}</h2>
            <ul className="list-disc pl-5 space-y-2 text-sm leading-relaxed">
              {topic.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    </div>
  );
};
