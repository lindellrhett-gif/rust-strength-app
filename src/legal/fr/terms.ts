import { LEGAL, representative } from '../config';

/**
 * French translation of src/legal/terms.ts (TERMS_OF_SERVICE), for Quebec. Both versions
 * are equally valid. Update it whenever the English changes:
 * TERMS_FR_SOURCE_VERSION must equal LEGAL.version, and a test checks that.
 * Translation not yet reviewed by a French-speaking lawyer.
 */
export const TERMS_FR_SOURCE_VERSION = '1.10.1';

export const TERMS_OF_SERVICE_FR = `# Conditions d’utilisation

**Dernière mise à jour : ${LEGAL.lastUpdatedFr}**

Les présentes Conditions constituent une entente entre vous et ${LEGAL.entity} (« nous ») qui régit votre utilisation de ${LEGAL.appName} (l’« Application »). En créant un compte, vous les acceptez.

## 1. Aucun conseil médical ou de conditionnement physique

**Lisez attentivement cette section.**

${LEGAL.appName} est un outil de consignation et de calcul. Ce **n’est pas** un dispositif médical, un service de soins de santé, un entraîneur personnel ni un substitut aux conseils d’un professionnel.

- Les suggestions de charge sont produites par une **formule mathématique** appliquée aux chiffres que vous saisissez. Ce sont des estimations, pas une prescription.
- Le maximum estimé sur une répétition est une **estimation**, pas une mesure, ni une cible sécuritaire.
- Les entraînements générés sont des **suggestions générales** établies à partir de votre équipement et de votre historique, et non un programme conçu pour vous par un professionnel.
- Les programmes sont des **plans généraux** tirés de la bibliothèque de l’Application. Leurs charges viennent d’une formule appliquée à ce que vous consignez, et ils ne sont pas conçus pour vous par un professionnel.
- La distance, l’allure, le dénivelé, les pas et les calories d’une course enregistrée sont des **estimations** tirées du GPS et des capteurs de mouvement de votre téléphone, qui peuvent être inexactes, surtout près de grands immeubles, sous les arbres ou dans les tunnels. Il en va de même de la distance et des calories actives que l’Application enregistre dans Apple Health ou Health Connect.
- Le Strength Score et les niveaux par levée sont des **estimations** tirées d’une formule publique (DOTS) et des repères approximatifs de l’Application selon le multiple du poids corporel. Ce ne sont ni une norme, ni un résultat de test, ni une mesure de votre santé.
- Les trophées, les séries et les points des ligues sont là pour vous motiver. Rien dans l’Application ne constitue une recommandation de vous entraîner malgré la douleur, une blessure ou l’épuisement.
- Les calories et les nutriments du journal alimentaire proviennent des étiquettes des aliments, d’USDA FoodData Central, d’Open Food Facts (dont les fiches sont ajoutées par ses utilisateurs) et de ce que vous saisissez. Ils peuvent être erronés ou manquants. Vérifiez l’étiquette quand c’est important pour vous.
- L’objectif calorique est une **estimation** tirée d’une équation standard (Mifflin-St Jeor) et des chiffres que vous entrez. Ce n’est ni un plan de régime ni un conseil en nutrition. Les objectifs de perte de poids ne sont offerts qu’aux adultes, d’après l’année de naissance que vous entrez.
- L’objectif calorique adaptatif est une **estimation** tirée des aliments, de l’exercice et des pesées que vous consignez et des réponses au calculateur d’objectif, et n’est fiable que dans la mesure où vous consignez bien. Ce n’est ni une mesure, ni un plan de régime, ni un avis médical. Il ne suggère des objectifs de perte de poids qu’aux adultes, d’après l’année de naissance que vous entrez.

**Le coach IA.** Les réponses, les notes d’entraînement et les bilans du coach sont rédigés par une intelligence artificielle à partir des renseignements que vous enregistrez. Ils peuvent être erronés ou incomplets, et ne constituent pas des conseils médicaux, nutritionnels ou professionnels. Le coach n’est ni une personne, ni un thérapeute, ni un conseiller. Ne l’utilisez pas à la place d’un médecin, d’un physiothérapeute, d’un diététiste ou d’un entraîneur qualifié, et arrêtez-vous pour obtenir de l’aide si quelque chose vous fait mal. Vous êtes responsable de ce que vous décidez de faire. Si vous pensez à vous faire du mal, communiquez avec une ligne d’écoute ou les services d’urgence, pas avec le coach : la façon dont le coach répond à ces messages est décrite (en anglais) à ${LEGAL.coachSafetyUrl}

**Soulever des poids comporte un risque réel de blessure grave.** Vous êtes l’unique responsable de décider ce qui est sécuritaire pour vous. Consultez un médecin ou un entraîneur qualifié avant de commencer ou de modifier un programme d’entraînement, en particulier si vous avez un problème de santé ou une blessure. Ne tentez pas de soulever une charge parce que l’Application vous l’a suggérée. Utilisez une technique, un équipement et des pareurs appropriés.

**Changer votre alimentation peut avoir des effets sur votre santé.** Parlez-en à un médecin ou à un diététiste-nutritionniste avant de le faire, surtout si vous êtes enceinte ou allaitez, si vous avez un problème de santé ou si vous avez déjà eu un trouble alimentaire. Ne comptez pas sur le journal alimentaire pour gérer un problème de santé, comme le diabète ou une allergie alimentaire.

**Courir à l’extérieur comporte ses propres risques.** Regardez où vous allez, pas votre téléphone, et respectez les règles de la circulation. Les cartes et les itinéraires enregistrés ne vous indiquent pas si un itinéraire est sécuritaire, légal ou ouvert au public.

## 2. Admissibilité

Vous devez avoir au moins ${LEGAL.minimumAge} ans, au moins ${LEGAL.minimumAgeCanada} ans si vous vivez au Canada, ou au moins ${LEGAL.minimumAgeEea} ans si vous vivez dans l’Union européenne, en Islande, au Liechtenstein ou en Norvège. En créant un compte, vous confirmez que vous avez l’âge requis. Si vous avez moins de 18 ans, vous devriez demander à un parent ou à un tuteur de passer en revue les présentes Conditions.

## 3. Votre compte

Vous êtes responsable de la sécurité de votre mot de passe, ou du compte Apple ou du compte Google avec lequel vous vous connectez, ainsi que des activités effectuées avec votre compte. Fournissez-nous des renseignements exacts et tenez-les à jour. Avisez-nous à ${LEGAL.contactEmail} si vous croyez que quelqu’un a accédé à votre compte sans votre autorisation.

Un seul compte par personne. Ne partagez pas, ne vendez pas et ne transférez pas votre compte.

## 4. Utilisation acceptable

L’Application comporte une dimension sociale : d’autres utilisateurs peuvent y voir votre nom d’utilisateur, votre nom affiché et vos statistiques d’entraînement. Dans les ligues, des personnes qui ne sont pas forcément vos amis peuvent voir votre nom d’utilisateur, le nom de votre équipe et vos points. Lorsque vous saisissez ou publiez quoi que ce soit qui est visible par une autre personne, ou que vous utilisez l’Application de quelque façon que ce soit, vous acceptez de ne pas :

- Harceler, menacer, intimider, traquer ou maltraiter qui que ce soit
- Usurper l’identité d’une personne ou d’une organisation, ou choisir un nom d’utilisateur, un nom affiché, un nom d’équipe ou un nom de ligue qui laisse croire que vous êtes quelqu’un d’autre
- Utiliser des noms ou des textes obscènes, haineux, sexuellement explicites ou discriminatoires
- Publier quoi que ce soit d’illégal ou qui porte atteinte aux droits d’autrui
- Publier ou nommer quoi que ce soit qui encourage le suicide, l’automutilation ou un trouble alimentaire
- Menacer de violence, ou faire la promotion du terrorisme ou de l’extrémisme violent
- Offrir, vendre ou promouvoir des drogues illégales, d’autres substances contrôlées (y compris les stéroïdes anabolisants) ou des armes
- Envoyer des pourriels aux autres utilisateurs ou envoyer des promotions non sollicitées
- Tenter d’accéder au compte ou aux données d’un autre utilisateur
- Sonder, balayer, surcharger ou perturber le service, en faire l’ingénierie inverse ou en moissonner les données
- Utiliser des moyens automatisés pour créer des comptes ou extraire des données
- Utiliser l’Application pour concevoir un produit concurrent
- Tenter d’amener le coach IA à produire du contenu nuisible, de contourner ses limites ou ses règles de sécurité, ou de l’utiliser à toute autre fin que votre propre entraînement

**Photos (dans les versions de l’Application qui les proposent).** Vous devez avoir 18 ans ou plus pour ajouter des photos, qu’il s’agisse de photos d’entraînement ou de photos de progression privées. Ne publiez que des photos que vous avez prises ou que vous avez le droit de partager, et n’ajoutez comme photos de progression que des photos de vous-même. Ne publiez ni nudité ni contenu sexuel, rien qui sexualise une personne de moins de 18 ans, ni violence ou blessures graphiques, ni automutilation, ni symboles haineux, ni consommation de drogues illégales, ni armes brandies de façon menaçante, ni documents privés de qui que ce soit. Ces règles s’appliquent aussi aux photos de progression, même si personne d’autre ne les voit. Les photos d’entraînement sont vérifiées automatiquement avant d’être montrées, et nous retirons les photos et suspendons les comptes qui enfreignent ces règles. Les photos de progression ne sont ni vérifiées automatiquement ni examinées, puisque vous êtes la seule personne à pouvoir les voir, mais si nous apprenons que l’une d’elles enfreint ces règles, nous pouvons la supprimer et suspendre votre compte. Nous signalons tout contenu d’abus sexuel sur mineur aux autorités.

### Ligues

Lorsque l’Application propose les ligues, vous pouvez jouer une saison contre d’autres personnes, avec des points tirés de votre propre entraînement. Les ligues sont gratuites.

- **Seulement pour le plaisir.** Il n’y a ni frais d’inscription, ni prix, ni argent dans une ligue, et les points ne valent rien en dehors de celle-ci. N’utilisez pas l’Application pour parier sur une ligue ni pour recueillir de l’argent pour une ligue.
- **Apple et Google.** Apple et Google ne commanditent pas les ligues et n’y participent d’aucune façon.
- **Points.** L’Application calcule les points automatiquement à partir de ce que vous consignez. Ils peuvent être inexacts, par exemple si un entraînement nous parvient une fois la semaine close. Le résultat affiché par l’Application est définitif.
- **Noms.** Les noms de ligue et d’équipe doivent respecter les règles ci-dessus. Nous pouvons renommer ou retirer une ligue ou un nom d’équipe qui les enfreint.
- **Entraînez-vous selon vos limites.** Tout ce que dit la section 1 s’applique aussi dans une ligue. Les points s’arrêtent à votre objectif, et le repos compte : les jours de repos peuvent être l’un de vos objectifs. Si vous êtes malade ou blessé, prenez la semaine de congé. Ne vous entraînez jamais malgré la douleur, une blessure ou une maladie pour gagner des points.
- **Les personnes de la ligue.** Elles ne sont pas forcément vos amis. Lorsque vous rejoignez une ligue, l’Application vous demande d’accepter ce que ces personnes verront, et la Politique de confidentialité le décrit. Vous pouvez quitter une ligue à tout moment.
- **Modifications.** Nous pouvons modifier le fonctionnement des ligues, ou y mettre fin, à tout moment, même pendant une saison.

## 5. Contenu que vous créez

Vous demeurez propriétaire de tout ce que vous entrez — vos données d’entraînement, les noms que vous saisissez, vos notes, vos photos et vos préférences. Vous nous accordez uniquement l’autorisation nécessaire pour faire fonctionner le service pour vous : stocker votre contenu, vous le présenter, montrer aux amis que vous avez acceptés les parties que vous avez choisi de partager avec eux, montrer aux personnes d’une ligue que vous rejoignez ce que décrit la Politique de confidentialité, et faire vérifier automatiquement les photos d’entraînement par notre fournisseur de services avant qu’elles ne soient montrées.

Nous ne revendiquons pas la propriété de votre contenu, et nous ne l’utilisons pas à des fins de marketing.

Vous êtes responsable de votre contenu et vous confirmez avoir le droit de le publier.

## 6. Signalements et application des règles

Si le nom d’utilisateur, le nom affiché ou le comportement d’une personne enfreint ces règles, signalez cette personne à partir de son profil dans l’Application, ou écrivez à ${LEGAL.contactEmail}. Pour signaler une photo d’entraînement, touchez le bouton ••• de la publication. Pour signaler une personne dans une ligue, ou un nom d’équipe ou de ligue, touchez ••• à côté du nom de cette personne dans League settings, sous People. Vous pouvez aussi bloquer immédiatement n’importe quel utilisateur, ce qui met fin à toute relation d’amitié entre vous et vous rend invisibles l’un pour l’autre. Dans une ligue dont vous faites tous les deux partie, vos noms sont masqués l’un à l’autre, mais vos points restent affichés.

**Toute personne peut signaler un contenu illégal**, avec ou sans compte. Écrivez à ${LEGAL.contactEmail} en indiquant où il se trouve dans l’Application et pourquoi vous croyez qu’il est illégal.

Nous examinons les signalements et pouvons retirer du contenu, restreindre des fonctionnalités, ou suspendre ou résilier les comptes qui enfreignent les présentes Conditions ou la loi. Nous visons à donner suite aux signalements de contenu abusif dans les 24 heures. Nous pouvons agir sans préavis lorsque la sécurité d’une personne est en danger. Une personne examine chaque signalement. Lorsque l’Application propose les photos d’entraînement, celles-ci sont aussi vérifiées automatiquement avant d’être montrées, et une photo refusée n’est pas publiée.

**Lorsque nous agissons, nous vous expliquons pourquoi.** Si nous retirons quelque chose que vous avez écrit, ou si nous restreignons, suspendons ou fermons votre compte, nous vous indiquons ce que nous avons fait, la règle ou la loi sur laquelle nous nous sommes fondés et comment contester la décision, à moins que la loi ou la sécurité d’une personne ne nous en empêche. Si vous croyez que nous nous sommes trompés, écrivez à ${LEGAL.contactEmail} et une personne réexaminera la décision. Vous pouvez aussi nous écrire pour vous plaindre de la façon dont nous traitons les signalements ou le contenu, ou dont nous nous acquittons de nos obligations en vertu de l’Online Safety Act du Royaume-Uni (loi britannique sur la sécurité en ligne), et nous vous répondrons.

**Point de contact.** Pour les utilisateurs et les autorités, y compris en vertu du règlement sur les services numériques de l’Union européenne (Digital Services Act) : ${LEGAL.contactEmail}, en anglais ou en français. Notre représentant légal dans l’Union européenne : ${representative(LEGAL.euRepresentative, 'dans l’Union européenne', 'fr')}.

## 7. Droit d’auteur

Si vous croyez qu’un contenu de l’Application porte atteinte à votre droit d’auteur, écrivez à ${LEGAL.contactEmail} en fournissant une description de l’œuvre, l’endroit où elle apparaît, vos coordonnées, une déclaration selon laquelle vous croyez que l’utilisation n’est pas autorisée, et une déclaration, faite sous peine de parjure, selon laquelle votre avis est exact et vous êtes autorisé à agir. Nous retirerons le contenu contrefaisant et pouvons résilier le compte des personnes qui récidivent.

## 8. Notre contenu

L’Application elle-même — son code, sa conception, ses textes, ses icônes et son image de marque — nous appartient ou appartient à nos concédants de licence. Les logiciels à code source ouvert intégrés à l’Application, ainsi que les données alimentaires d’USDA FoodData Central et d’Open Food Facts, sont utilisés selon leurs propres licences, que l’Application énumère sous **Profile → Privacy & legal → Acknowledgements** (l’application est en anglais; les menus sont indiqués tels qu’ils apparaissent à l’écran). Nous vous accordons une licence personnelle, non exclusive, incessible et révocable pour utiliser l’Application, pour votre propre usage non commercial. Vous ne pouvez pas la copier, la modifier, la distribuer ni la vendre, ni créer des œuvres dérivées à partir de celle-ci.

## 9. ${LEGAL.appName} Pro

Les fonctionnalités de base de l’Application sont gratuites. ${LEGAL.appName} Pro est une mise à niveau facultative qui ajoute des fonctionnalités supplémentaires, que l’Application présente avant l’achat. Il est vendu sous forme d’abonnement mensuel ou annuel, ou d’achat unique « Lifetime » (à vie).

- **Prix et facturation.** Le prix est affiché dans l’Application avant que vous confirmiez. Le paiement est perçu par la boutique où vous achetez, et non par nous : par Apple au moyen de votre compte Apple sur iPhone, ou par Google au moyen de Google Play sur Android. Il est soumis aux conditions de cette boutique.
- **Renouvellement automatique (mensuel et annuel).** Un abonnement se renouvelle automatiquement à la fin de chaque période, au prix alors en vigueur, à moins que vous ne l’annuliez avant la fin de la période (sur iPhone, au moins 24 heures avant). Sur iPhone, Apple facture le renouvellement dans les 24 heures qui précèdent la fin de la période.
- **Lifetime (à vie).** Un paiement unique qui débloque Pro aussi longtemps que nous offrons Pro dans l’Application. Il ne se renouvelle pas, et il n’y a rien à annuler. « Lifetime » (à vie) désigne la durée de vie du service Pro, et non votre vie : si nous cessons d’offrir l’Application ou Pro, l’accès Lifetime prend fin en même temps.
- **Essais gratuits.** Si un essai gratuit est offert, le prix vous est facturé à la fin de l’essai, à moins que vous n’annuliez avant. Sur iPhone, toute partie inutilisée d’un essai gratuit prend fin lorsque vous achetez un abonnement.
- **Annulation.** Vous pouvez annuler à tout moment : sur iPhone dans Réglages > votre nom > Abonnements, et sur Android dans l’application Play Store > votre profil > Paiements et abonnements > Abonnements. Pro reste alors actif jusqu’à la fin de la période que vous avez payée. Supprimer l’Application ou votre compte n’annule pas votre abonnement.
- **Remboursements.** Sur iPhone, les achats sont traités par Apple; les demandes de remboursement doivent donc être adressées à Apple, selon ses politiques, et nous ne pouvons pas émettre de remboursement nous-mêmes. Sur Android, vous pouvez demander un remboursement à Google Play, selon ses politiques, ou nous écrire à ${LEGAL.contactEmail}, car nous pouvons rembourser un achat fait sur Google Play.
- **Changements de prix.** Si le prix change, la boutique où vous avez acheté vous en informe à l’avance et, lorsque ses règles ou la loi l’exigent, vous demande votre accord avant de vous facturer le nouveau prix.
- **Le coach IA.** Pro comprend le coach IA, avec des limites sur le nombre de messages que vous pouvez envoyer : 20 sur toute période de 24 heures et 150 sur toute période de 30 jours. Les notes d’entraînement et les bilans hebdomadaires ne sont pas comptés dans ces limites. Nous pouvons modifier ces limites, ou le fournisseur d’IA, pour que le coach continue de fonctionner à un coût raisonnable; si nous réduisons les limites, nous l’annoncerons d’abord dans l’Application. Sans Pro, vous pouvez activer le coach pour une note gratuite après un entraînement, une seule fois par compte.
- **Modifications de Pro.** Nous pouvons ajouter, modifier ou retirer des fonctionnalités de Pro. Si une modification réduit de façon importante ce que comprend Pro, nous vous en informerons avant son entrée en vigueur, et vous pourrez annuler.

### Mois gratuits pour les amis invités

Là où l’Application le propose, vous pouvez obtenir des mois gratuits de ${LEGAL.appName} Pro en invitant des amis.

- **Qui reçoit la récompense.** Seulement la personne qui a invité l’ami. L’ami invité ne reçoit rien pour son inscription.
- **Quand un ami compte.** L’ami doit créer un nouveau compte, entrer votre nom d’utilisateur lorsque l’Application lui demande qui l’a invité (dans ses 7 premiers jours), devenir votre ami dans l’Application et, dans ses 14 premiers jours, terminer 3 entraînements dans l’Application d’au moins 3 séries de travail chacun, commencés sur au moins 2 jours civils différents en temps universel coordonné (UTC). Les entraînements importés à partir d’un fichier ne comptent pas. Nous vérifions environ une fois par heure, et un ami qui n’a pas compté lors de la vérification qui suit le 21e jour après qu’il a entré votre nom d’utilisateur ne peut plus compter; une étape terminée juste avant peut donc arriver trop tard. Un ami ne compte qu’une fois, et pour une seule personne.
- **Ce que vous obtenez.** Un mois gratuit (30 jours) de Pro lorsque votre premier ami compte, un autre à 4 amis, un autre à 9, puis un autre tous les 5 amis. Vous pouvez obtenir au plus 6 mois gratuits sur toute période de 365 jours. Un mois arrive habituellement en quelques heures et commence après tout mois gratuit déjà en cours.
- **Si vous payez déjà.** Si vous payez Pro par l’App Store ou Google Play, un mois obtenu est conservé et commence à la fin de votre forfait payé; il ne suspend ni ne réduit votre facturation. Les membres Lifetime (à vie) n’obtiennent pas de mois.
- **Aucune valeur monétaire.** Les mois gratuits ne peuvent être ni échangés contre de l’argent ni transférés à une autre personne, et ils prennent fin si votre compte est supprimé.
- **Utilisation loyale.** Nous pouvons retenir une récompense pour vérification, par exemple lorsque plusieurs sont obtenues en quelques jours, et nous pouvons refuser ou retirer des récompenses, ou mettre fin à votre participation, si nous croyons que des comptes ont été créés ou utilisés uniquement pour obtenir des récompenses (comme des comptes faux ou en double).
- **Modifications.** Nous pouvons modifier ce programme ou y mettre fin à tout moment. Les mois déjà accordés restent sur votre compte.

## 10. Disponibilité

Nous pouvons modifier, suspendre ou abandonner toute partie de l’Application à tout moment. Nous ne garantissons pas qu’elle sera disponible, sans interruption ou exempte d’erreurs. Nous pouvons imposer des limites de stockage ou d’utilisation.

**Conservez vos propres copies de tout ce qui est important pour vous.** Utilisez l’outil d’exportation des données de l’Application pour en télécharger une copie, ou exportez vos entraînements dans un fichier CSV.

## 11. Fermeture de votre compte

Vous pouvez supprimer votre compte à tout moment à partir de **Profile → Privacy & legal → Delete account**. Vos données sont alors supprimées définitivement, et cette opération est irréversible. Les photos d’entraînement signalées ou retenues pour examen peuvent être conservées pendant un certain temps, comme l’explique la Politique de confidentialité. Si vous faites partie d’une ligue dont le repêchage a commencé, votre équipe y reste sous le nom « Former member » (ancien membre), avec ses points finaux seulement.

Nous pouvons suspendre ou résilier votre compte si vous enfreignez les présentes Conditions, si la loi l’exige ou si nous cessons d’exploiter l’Application.

## 12. Exclusions de garantie

**L’APPLICATION EST FOURNIE « TELLE QUELLE » ET « SELON SA DISPONIBILITÉ », SANS GARANTIE D’AUCUNE SORTE, EXPRESSE OU IMPLICITE, Y COMPRIS QUANT À LA QUALITÉ MARCHANDE, À L’ADAPTATION À UN USAGE PARTICULIER, AU TITRE DE PROPRIÉTÉ ET À L’ABSENCE DE CONTREFAÇON.**

Nous ne garantissons pas que l’Application répondra à vos besoins, qu’elle fonctionnera sans interruption ou sans erreur, que les défauts seront corrigés, ni que les calculs, estimations ou suggestions qu’elle produit sont exacts ou appropriés pour vous.

Certains territoires ne permettent pas l’exclusion de certaines garanties; il se peut donc que des parties de la présente section ne s’appliquent pas à vous.

## 13. Limitation de responsabilité

**DANS TOUTE LA MESURE PERMISE PAR LA LOI, NOUS NE SERONS PAS RESPONSABLES DES DOMMAGES INDIRECTS, ACCESSOIRES, SPÉCIAUX OU CONSÉCUTIFS, NI DES DOMMAGES-INTÉRÊTS EXEMPLAIRES OU PUNITIFS, NI DE TOUTE PERTE DE PROFITS, DE DONNÉES OU D’ACHALANDAGE, NI DE TOUT PRÉJUDICE CORPOREL, DÉCOULANT DE VOTRE UTILISATION DE L’APPLICATION.**

**NOTRE RESPONSABILITÉ TOTALE POUR L’ENSEMBLE DES RÉCLAMATIONS RELATIVES À L’APPLICATION N’EXCÉDERA PAS CENT DOLLARS AMÉRICAINS (100 $ US).**

Certains territoires ne permettent pas de limiter la responsabilité pour un préjudice corporel ou une faute lourde; il se peut donc que des parties de la présente section ne s’appliquent pas à vous. Rien dans les présentes ne limite une responsabilité que la loi ne permet pas de limiter.

## 14. Indemnisation

Dans la mesure permise par la loi, vous acceptez d’indemniser ${LEGAL.entity} et de la tenir indemne de toute réclamation, de tous dommages et de tous frais juridiques raisonnables découlant de votre utilisation de l’Application, de votre contenu ou de votre violation des présentes Conditions.

## 15. Droit applicable et règlement des différends

Les présentes Conditions sont régies par les lois de l’État ${LEGAL.governingStateFr}, sans égard aux règles de conflit de lois.

Veuillez d’abord communiquer avec nous à ${LEGAL.contactEmail} — la plupart des problèmes peuvent être réglés de façon informelle. Si nous ne parvenons pas à régler un différend dans un délai de 30 jours, il sera porté devant les tribunaux d’État ou fédéraux situés dans l’État ${LEGAL.governingStateFr}, et vous et nous acceptons la compétence de ces tribunaux.

Rien dans les présentes n’empêche l’un ou l’autre d’entre nous d’intenter une action devant un tribunal des petites créances.

**Si vous vivez à l’extérieur des États-Unis**, le choix du droit de l’État ${LEGAL.governingStateFr} ne vous prive pas de la protection des lois sur la protection du consommateur de l’endroit où vous vivez auxquelles il est impossible de déroger par contrat, et si ces lois vous permettent d’intenter une action devant les tribunaux de votre lieu de résidence, vous pouvez toujours le faire.

- **Australie.** Si vous agissez à titre de consommateur, rien dans les présentes Conditions n’exclut, ne restreint ni ne modifie une garantie, un droit ou un recours dont vous disposez en vertu de l’Australian Consumer Law (loi australienne sur la protection du consommateur).
- **Nouvelle-Zélande.** Si vous agissez à titre de consommateur, rien dans les présentes Conditions ne limite les droits que vous confère le Consumer Guarantees Act 1993 (loi néo-zélandaise sur les garanties offertes aux consommateurs) ou le Fair Trading Act 1986 (loi néo-zélandaise sur les pratiques commerciales loyales).
- **Canada.** Si vous vivez au Québec, rien dans les présentes Conditions ne limite les droits que vous confère la Loi sur la protection du consommateur du Québec, et vous pouvez intenter une action devant les tribunaux du Québec.
- **Royaume-Uni et Union européenne.** Si vous agissez à titre de consommateur, vous conservez les droits que vous accorde la loi sur la protection du consommateur de l’endroit où vous vivez, et vous pouvez intenter une action devant les tribunaux de votre lieu de résidence.

## 16. Apple et Google

Les présentes Conditions sont conclues entre vous et nous, et non avec Apple ou Google. Apple et Google ne sont pas responsables de l’Application ni des réclamations qui s’y rapportent, et ils sont des tiers bénéficiaires des présentes Conditions, avec le droit de les faire valoir contre vous. Votre utilisation est également soumise aux conditions applicables de l’App Store ou de Google Play.

## 17. Modifications

Nous pouvons mettre à jour les présentes Conditions. Si la modification est importante, nous mettrons à jour la date ci-dessus et vous demanderons d’accepter la nouvelle version dans l’Application. Si vous continuez d’utiliser l’Application par la suite, vous acceptez la modification.

## 18. Dispositions générales

Si une disposition est inapplicable, les autres demeurent en vigueur. Le fait que nous n’appliquions pas une disposition ne constitue pas une renonciation à celle-ci. Les présentes Conditions, avec la Politique de confidentialité, constituent l’intégralité de l’entente entre nous.

**Langues.** Les présentes Conditions et la Politique de confidentialité sont offertes en français et en anglais (version anglaise : ${LEGAL.termsUrl} et ${LEGAL.privacyPolicyUrl}, et dans l’Application sous **Profile → Privacy & legal**). Les deux versions ont la même valeur juridique. Vous pouvez lire l’une ou l’autre avant de donner votre accord.

## 19. Nous joindre

${LEGAL.entity}
${LEGAL.postalAddress}
${LEGAL.contactEmail}
`;
