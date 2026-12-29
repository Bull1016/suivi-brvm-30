import React from "react";
import { InfoPage, type InfoTopic } from "./InfoPage";

/** Public address for questions about personal data. */
const CONTACT_EMAIL = "octavel679@gmail.com";

/** Keep in step with lib/community/auth.ts, the rate limits of lib/brvm/http.ts and index.html. */
const TOPICS: InfoTopic[] = [
  {
    title: "Sans compte",
    points: [
      "Consulter le site ne demande aucun compte.",
      "Vos titres favoris, votre sélection à comparer et le choix du thème restent dans votre navigateur.",
      "Votre adresse IP sert à limiter le nombre de requêtes. Le compteur est effacé peu après la fin de la période de contrôle, d'une heure au plus.",
    ],
  },
  {
    title: "Avec un compte",
    points: [
      "Le site enregistre votre adresse e-mail et, si vous passez par Google, l'identifiant de votre compte Google. Ni votre nom ni votre photo Google ne sont conservés.",
      "Les autres membres voient seulement votre pseudo, votre avatar et vos messages. L'exploitant du site peut relier un pseudo à une adresse e-mail.",
      "Vos publications, réponses, votes et signalements sont enregistrés avec leur date. L'auteur d'un message signalé ne sait pas qui l'a signalé.",
      "Un cookie, indispensable à la connexion, vous garde connecté 30 jours au plus.",
    ],
  },
  {
    title: "Services utilisés",
    points: [
      "Vercel héberge le site, Neon la base des comptes et des messages, Upstash les données de marché et les compteurs de requêtes. La base des comptes se trouve aux États-Unis.",
      "Resend envoie les codes de connexion par e-mail, et prévient l'équipe du site d'un signalement, sans le texte du message. Google intervient si vous choisissez de vous connecter avec lui.",
      "Les polices viennent de Google Fonts et la barre de commentaires de Tonen : ces deux services reçoivent votre adresse IP à l'ouverture d'une page.",
    ],
  },
  {
    title: "Effacer vos données",
    points: [
      "Vous pouvez modifier ou supprimer vos messages à tout moment. Leur texte est alors effacé de la base. Un message masqué par la modération ne vous est plus accessible.",
      "« Mon compte » permet de supprimer votre compte : l'adresse e-mail, les sessions et le lien avec Google sont effacés.",
      "Les messages que vous n'avez pas supprimés restent en ligne sous la mention « Compte supprimé ». Supprimez-les d'abord si vous ne voulez pas les laisser.",
      "Si votre compte était bloqué au moment de sa suppression, le site garde une empreinte de votre adresse e-mail. Elle ne permet pas de lire l'adresse et sert seulement à empêcher une réinscription. Elle est effacée si le blocage est levé.",
      "La base garde un historique technique de quelques heures, qui permet de réparer une erreur.",
    ],
  },
  {
    title: "Contact",
    points: [
      <>
        Pour toute question sur vos données, écrivez à{" "}
        <a href={`mailto:${CONTACT_EMAIL}`} className="underline hover:no-underline break-all">
          {CONTACT_EMAIL}
        </a>
        .
      </>,
    ],
  },
];

/** Page /confidentialite: personal data kept by the site, and how to erase it. */
export const PrivacyPage: React.FC = () => (
  <InfoPage title="Confidentialité" intro="Les données que le site conserve, à quoi elles servent et comment les effacer." topics={TOPICS} />
);
