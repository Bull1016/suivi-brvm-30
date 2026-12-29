import React from "react";
import { COMMUNITY_PATH } from "../../utils/route";
import { InfoPage, type InfoTopic } from "../InfoPage";

const TOPICS: InfoTopic[] = [
  {
    title: "Pas de conseil en investissement",
    points: [
      "Les messages n'engagent que leurs auteurs et ne constituent pas un conseil en investissement. Vérifiez les informations avant toute décision.",
      "Présentez une opinion comme une opinion. Pour un chiffre ou une annonce, citez votre source.",
      "Si vous détenez la valeur dont vous parlez, dites-le.",
    ],
  },
  {
    title: "Ce qui n'est pas accepté",
    points: [
      "Les insultes, les menaces, le harcèlement et les propos discriminatoires.",
      "Les fausses informations, les rumeurs présentées comme des faits et les appels à acheter ou à vendre en groupe pour faire bouger un cours.",
      "Les informations confidentielles sur une société cotée.",
      "La publicité, les offres de placement, les promesses de gain et les demandes d'argent.",
      "Les données personnelles, les vôtres ou celles d'une autre personne : nom, téléphone, adresse, compte bancaire.",
    ],
  },
  {
    title: "Signalement et modération",
    points: [
      "« Signaler », sous chaque message, prévient l'équipe du site. L'auteur du message ne sait pas qui l'a signalé.",
      "Un message contraire aux règles peut être masqué. Un compte qui ne les respecte pas peut être bloqué : il ne peut alors plus publier, répondre, voter ni signaler.",
      "Les messages ne sont pas relus avant leur mise en ligne.",
    ],
  },
];

/** Page /communaute/regles: what members may write and how messages are moderated. */
export const RulesPage: React.FC = () => (
  <InfoPage
    title="Règles de la communauté"
    intro="Ces règles s'appliquent aux publications et aux réponses."
    topics={TOPICS}
    back={{ href: COMMUNITY_PATH, label: "Retour à la communauté" }}
  />
);
