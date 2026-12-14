# Politique de confidentialité

**Dernière mise à jour : 14 décembre 2026**

L’application Rust Strength est exploitée par Bluestem Software LLC (« nous »). Cette politique explique ce que nous recueillons, pourquoi, et ce que vous pouvez faire à ce sujet.

Nous avons conçu cette application pour recueillir le moins de renseignements possible. Nous ne vendons pas vos données, nous n’affichons pas de publicité et nous n’utilisons aucune trousse de développement logiciel (SDK) d’analyse ou de pistage.

## 1. Renseignements que nous recueillons

### Ce que vous nous fournissez directement

- **Adresse courriel et mot de passe.** Nécessaires pour créer un compte et vous connecter. Nous utilisons aussi votre adresse courriel pour vous envoyer un code à usage unique qui la confirme lors de votre inscription, et un autre si vous demandez à réinitialiser votre mot de passe; nous ne l’utilisons à aucune autre fin. Nous ne conservons jamais votre mot de passe sous une forme lisible : il est haché par notre fournisseur d’authentification, Supabase, et nous ne le voyons jamais.
- **Ou, si vous vous connectez avec Apple ou Google.** Au lieu d’un mot de passe, vous pouvez vous connecter avec votre compte Apple ou votre compte Google. Apple ou Google confirme qu’il s’agit bien de vous et nous transmet votre adresse courriel et un identifiant de compte, que nous conservons pour vous reconnaître la prochaine fois. Apple vous permet de masquer votre véritable adresse derrière une adresse de relais privée qui vous transfère les messages. Nous demandons à Apple votre adresse courriel seulement, pas votre nom. Google transmet aussi votre nom et un lien vers votre photo de profil; nous les supprimons tous les deux avant qu’ils soient enregistrés avec votre compte. Nous ne voyons jamais votre mot de passe Apple ou Google.
- **Nom d’utilisateur et nom affiché.** Votre compte commence avec un pseudonyme généré au hasard (par exemple `lifter_7f3a91`). Il ne contient rien à votre sujet. Vous pouvez le changer, et ce n’est qu’une fois votre propre pseudonyme choisi que les autres utilisateurs peuvent vous trouver.
- **Poids corporel (facultatif).** Sert à calculer la charge des exercices au poids du corps et des exercices assistés, comme les tractions ou un appareil à dips assisté, et à estimer les calories brûlées pendant une course enregistrée. Vous pouvez le laisser vide; les exercices assistés vous le demandent alors avant que vous les consigniez. Si vous consignez des pesées dans le journal alimentaire, la plus récente devient votre poids corporel.
- **Données d’entraînement.** Les exercices, les charges, les répétitions, la durée de maintien des exercices chronométrés comme la planche, le RPE (effort perçu), les séries, les entraînements, les préréglages, les séances planifiées, les jours de repos, ainsi que les salles d’entraînement et les appareils que vous nommez.
- **Données d’activité.** Les activités que vous consignez, comme des courses ou des sports, leur durée et, seulement si vous choisissez de les saisir, la distance, le nombre de pas et les calories brûlées.
- **Courses que vous enregistrez (facultatif).** Si vous enregistrez une course, l’application utilise la position précise de votre téléphone pendant l’enregistrement, y compris lorsque l’écran est verrouillé, pour mesurer votre distance et votre allure et pour tracer votre parcours. Nous conservons le parcours (ses points, avec l’altitude et l’heure à chacun d’eux), votre distance, votre temps en mouvement et votre temps total, vos temps intermédiaires, vos meilleurs efforts et vos calories estimées, ainsi que le titre, les notes et l’évaluation de l’effort que vous ajoutez, le cas échéant. La position n’est enregistrée qu’entre le moment où vous touchez Start et celui où vous touchez Finish (l’application est en anglais; les menus sont indiqués tels qu’ils apparaissent à l’écran). Avant que vous touchiez Start, pendant que l’écran d’enregistrement est ouvert, l’application lit aussi votre position sur votre téléphone pour afficher la qualité du signal GPS et centrer la carte; cette position n’est ni conservée ni transmise à nos serveurs. Rien n’est suivi à aucun autre moment. Vous pouvez aussi saisir une course à la main, sans aucune position.
- **Pas (facultatif).** Si vous autorisez l’accès à Mouvements et forme, l’application lit le nombre de pas à partir des capteurs de mouvement de votre iPhone. Sur Android, l’application ne compte pas les pas. Le total de pas d’une course enregistrée est conservé avec la course. Vos nombres de pas quotidiens restent sur votre téléphone, sauf si vous activez « Share daily steps » (dans Profile, sous Sharing with friends, désactivé par défaut) : l’application téléverse alors, chaque fois que vous l’ouvrez, un total par jour pour la dernière semaine, pour le classement des pas et le trophée Steps. Si vous le désactivez, les totaux déjà téléversés sont supprimés.
- **Zones de confidentialité (facultatif).** Les lieux que vous ajoutez, comme votre domicile, sous la forme d’un point et d’une taille, pour que les cartes que vous partagez masquent le début et la fin des courses à ces endroits. Vous êtes la seule personne à pouvoir les voir.
- **Parcours sauvegardés (facultatif).** Les parcours que vous sauvegardez à partir de vos propres courses pour les refaire, avec les noms que vous leur donnez.
- **Paramètres de course.** La pause automatique, les annonces vocales, votre objectif de distance hebdomadaire, et si les nouvelles courses et leurs cartes sont partagées par défaut.
- **Trophées affichés à côté de votre nom (facultatif).** Jusqu’à deux trophées que vous choisissez d’afficher à côté de votre nom.
- **Préférences.** Les unités (lb/kg), votre plage de répétitions cible, l’équipement dont vous disposez habituellement et, si vous répondez aux questions que l’application pose au départ, ce pour quoi vous vous entraînez, pourquoi cela compte pour vous, depuis combien de temps vous soulevez des poids et combien de jours par semaine vous pouvez vous entraîner. Chaque réponse est choisie dans une liste.
- **Réactions.** Si vous réagissez à la séance d’un ami dans le fil d’actualité, nous conservons la publication à laquelle vous avez réagi et la réaction que vous avez choisie.
- **Signalements que vous faites.** Si vous signalez un autre utilisateur, nous conservons la personne que vous avez signalée, le motif et tout ce que vous écrivez. Si vous signalez une photo d’entraînement, nous conservons aussi la photo et l’entraînement que vous avez signalés.
- **Journal alimentaire (seulement avec Rust Strength Pro).** Les aliments et les boissons que vous consignez, avec la quantité, le repas, le jour et l’heure, ainsi que les calories et les nutriments correspondant à cette quantité; les aliments, les recettes et les repas sauvegardés que vous créez, y compris tout code-barres que vous ajoutez; les notes sur une journée et le fait que vous l’ayez marquée comme terminée ou non; l’eau que vous consignez; vos pesées; vos objectifs nutritionnels; et les paramètres de votre journal, comme le nom des repas, les calories ou les kilojoules, et un objectif d’eau. Lorsque vous importez une recette à partir d’un lien, nous conservons la recette que vous sauvegardez, pas le lien.
- **Les données du calculateur d’objectif (facultatif).** Votre taille, votre année de naissance, votre sexe pour l’équation (vous pouvez l’omettre), le degré d’activité de vos journées, un poids cible et la variation hebdomadaire que vous visez. Elles servent uniquement à estimer un objectif calorique et à déterminer quels objectifs vous sont proposés : les objectifs de perte de poids ne sont proposés qu’aux adultes. Vous pouvez plutôt fixer vous-même un objectif calorique, ce qui ne nécessite que votre année de naissance.
- **Votre achat (seulement si vous achetez Rust Strength Pro).** Apple encaisse le paiement si vous achetez sur iPhone, et Google Play si vous achetez sur Android; nous ne voyons jamais les détails de votre carte, votre compte Apple ni votre compte Google. Par l’intermédiaire de notre fournisseur d’abonnements, RevenueCat, nous apprenons quel forfait vous avez acheté (mensuel, annuel ou Lifetime, c’est-à-dire à vie), quand, son prix et sa devise, les identifiants de transaction ou de commande d’Apple ou de Google Play, s’il s’agit d’un essai gratuit, s’il sera renouvelé ou s’il a été remboursé, et quand il prend fin. Nous conservons le fait que vous avez Pro ou non, le forfait, et la date de son renouvellement ou de sa fin, pour débloquer les fonctionnalités de Pro.
- **Ce que vous demandez au coach IA (avec Rust Strength Pro, ou pour l’unique note d’entraînement gratuite sans Pro, et seulement si vous activez le coach).** Vos messages au coach, ses réponses, les notes qu’il rédige après vos entraînements et ses bilans hebdomadaires, toute réponse que vous signalez et la raison que vous donnez, votre réponse à la question « Avez-vous 18 ans ou plus? », et la date à laquelle vous avez activé le coach. Nous conservons aussi un relevé de chaque réponse du coach (quand, sa longueur et son coût estimé) pour appliquer les limites de messages du coach.
- **Photos d’entraînement (dans les versions de l’application qui les proposent, pour l’instant seulement aux États-Unis), seulement si vous avez 18 ans ou plus et en ajoutez une à un entraînement terminé.** La photo que vous prenez ou choisissez, réduite et enregistrée de nouveau comme une nouvelle image, sans sa position ni les détails de l’appareil. Nous la conservons avec votre compte et ne la montrons qu’aux personnes qui peuvent voir cet entraînement (section 4). Avant d’être montrée, elle est vérifiée automatiquement (section 5). Nous notons aussi quand vous avez confirmé avoir 18 ans ou plus et accepté la vérification, le résultat de chaque vérification, et les photos que vous avez masquées en les signalant. Avec chaque photo, nous conservons l’adresse Internet depuis laquelle elle a été envoyée, afin de pouvoir agir en cas d’abus et le signaler comme la loi l’exige; elle est supprimée avec le fichier de la photo, sauf si nous conservons cette photo, ou toutes les photos du compte, pour examen ou comme preuve (section 7).
- **Qui vous a invité (facultatif, là où l’application le propose).** Si vous entrez le nom d’utilisateur de la personne qui vous a invité, nous conservons ce lien entre vos deux comptes et lui envoyons une demande d’ami de votre part. Pour calculer ses mois gratuits de Rust Strength Pro, nous vérifions si votre compte est devenu son ami et si vos premiers entraînements respectent la règle des Conditions. Elle voit seulement combien des amis qu’elle a invités ont compté, jamais lesquels, dans l’application comme dans son fichier **Download my data**. Si vous invitez des amis, nous conservons un relevé des mois gratuits que vous avez obtenus et de la date où chacun est accordé, ce que nous faisons par l’intermédiaire de RevenueCat (section 5).

### Ce qui est créé automatiquement

- **Horodatages.** Le début et la fin des entraînements et des activités, pour que l’application puisse afficher les durées, les séquences de jours d’entraînement et l’historique.
- **Un identifiant de compte aléatoire.** Sert à associer vos données à votre compte.
- **Une trace de votre acceptation.** Lorsque vous acceptez les Conditions d’utilisation et la Politique de confidentialité, consentez à notre utilisation de vos renseignements sur la santé (section 2) et confirmez votre âge, nous conservons la version que vous avez acceptée et la date de votre acceptation. Nous conservons le fait que vous avez confirmé votre âge, jamais votre date de naissance. (Le calculateur d’objectif du journal alimentaire demande une année de naissance, comme décrit ci-dessus.)
- **Journaux de serveur.** Notre hébergeur enregistre des renseignements techniques courants, y compris les adresses IP, pour faire fonctionner et sécuriser le service.

### Ce que nous ne recueillons PAS

Nous ne recueillons pas votre vrai nom, votre numéro de téléphone, vos vidéos, vos contacts, les données de votre microphone, vos identifiants publicitaires, vos données biométriques, vos identifiants gouvernementaux ni vos renseignements de paiement. Nous ne recueillons une photo que lorsque vous en ajoutez une à un entraînement, et votre position que pendant que vous enregistrez une course, comme décrit ci-dessus.

L’application peut demander les autorisations d’appareil suivantes, chacune seulement lorsque vous utilisez la fonctionnalité qui en a besoin, et chacune peut être désactivée à tout moment dans les réglages de votre téléphone :

- **Notifications**, seulement si vous activez « Alert when rest is over » ou Reminders (rappels des jours d’entraînement et rappel de série) dans votre profil. Ces notifications sont programmées sur votre téléphone, par votre téléphone, à partir de ce que l’application vous montre déjà, comme les jours que vous avez choisis, ce que vous avez planifié et si vous vous êtes entraîné aujourd’hui. Aucun jeton de notification poussée (push) ni identifiant d’appareil n’est créé, et rien à leur sujet ne nous est transmis.
- **Localisation**, seulement pendant que vous utilisez l’application (« Lorsque l’app est active » sur iPhone), lorsque vous commencez à enregistrer une course, ou si vous choisissez de placer une zone de confidentialité à l’endroit où vous vous trouvez. L’application ne demande jamais « Toujours » ni « Toujours autoriser ».
- **Mouvements et forme** (sur iPhone seulement), lorsque vous commencez une course, choisissez d’afficher les pas du jour ou activez Share daily steps.
- **Photos, ajout seulement**, la première fois que vous touchez Save to Photos sur une carte de partage (voir la section 4). L’application peut ajouter la carte à votre photothèque; elle ne peut ni voir ni lire votre photothèque. Quand vous ajoutez une photo d’entraînement depuis votre photothèque, vous la choisissez dans le sélecteur de photos de votre téléphone, qui ne donne à l’application que la photo choisie et ne demande aucune autorisation. Rien d’autre dans votre photothèque n’est téléversé.
- **Appareil photo**, la première fois que vous ouvrez le lecteur de codes-barres dans le journal alimentaire, ou que vous choisissez de prendre une photo d’entraînement. Pour un code-barres, celui-ci est lu sur votre téléphone et l’image captée par l’appareil photo n’est ni enregistrée, ni conservée, ni envoyée nulle part; seul le numéro du code-barres est utilisé, pour rechercher l’aliment (voir la section 5). Vous pouvez plutôt saisir un code-barres. Une photo d’entraînement que vous prenez sert uniquement de photo à cet entraînement.

Pendant l’enregistrement d’une course, et pendant que la minuterie de repos s’écoule entre les séries, l’application affiche ces renseignements sur l’écran verrouillé et dans la Dynamic Island (le temps, la distance et l’allure d’une course; le repos restant et votre prochaine série), où toute personne qui tient votre téléphone peut les voir. Cela ne nécessite aucune autorisation, se fait sur votre téléphone, et rien à ce sujet ne nous est transmis. Vous pouvez désactiver cet affichage sous Activités en direct dans les réglages de votre téléphone pour l’application. Android n’a pas d’affichage de ce genre sur l’écran verrouillé : pendant l’enregistrement d’une course, Android affiche plutôt une notification « Recording your run », qu’il exige pour une application qui mesure la position lorsque l’écran est éteint. Elle est créée sur votre téléphone et rien à ce sujet ne nous est transmis.

## 2. Renseignements sur la santé et la condition physique

Les données d’entraînement, le poids corporel, les calories brûlées, le nombre de pas et tout le contenu du journal alimentaire (ce que vous mangez et buvez, les pesées, les objectifs nutritionnels et les données du calculateur d’objectif) sont des **renseignements liés à la santé**. Certaines lois d’États américains, dont la My Health My Data Act de l’État de Washington (loi sur les données de santé des consommateurs), considèrent cette catégorie comme particulièrement sensible. Notre Consumer Health Data Privacy Policy (en anglais) expose, dans un document distinct, quelles données de santé nous recueillons, d’où elles proviennent, qui les reçoit et comment exercer vos droits : https://bluestemsoftware.com/rust-strength/health-data.html Les parcours des courses que vous enregistrez sont des renseignements de localisation précis et peuvent révéler où vous habitez ou passez votre temps. Vous êtes la seule personne à pouvoir voir le parcours complet d’une course. Vos amis ne voient un tracé écourté que si vous choisissez de partager la carte d’une course (voir la section 4).

Nous les utilisons uniquement pour faire fonctionner les fonctionnalités que vous voyez : afficher votre historique, estimer votre charge maximale sur une répétition, suggérer votre prochaine charge, enregistrer vos courses, calculer vos statistiques et vos trophées, et tenir votre journal alimentaire, ses totaux, ses objectifs et ses rapports.

**Le coach IA.** Si vous avez Rust Strength Pro et activez le coach (ou, sans Pro, l’activez pour l’unique note gratuite après un entraînement), chaque fois que vous lui posez une question, ainsi qu’après un entraînement ou au début d’une semaine, nous envoyons à Anthropic, l’entreprise dont l’intelligence artificielle rédige les réponses du coach, un résumé de votre entraînement : vos entraînements et vos séries des 8 dernières semaines, vos totaux hebdomadaires, l’évolution de votre force et, pour chaque exercice qui y figure, votre meilleure charge estimée de tous les temps et la date à laquelle vous l’avez établie (qui peut remonter à n’importe quand), vos courses et autres activités des 8 dernières semaines, les moyennes et les objectifs de votre journal alimentaire, vos pesées et votre poids corporel, votre unité de poids, votre plage de répétitions et votre équipement, vos réponses aux questions de départ de l’application (votre objectif, pourquoi il compte pour vous, votre expérience et vos jours par semaine) si vous permettez au coach de les lire, et si vous avez dit avoir 18 ans ou plus, avec votre message et vos échanges récents avec le coach. Après un entraînement, il reçoit aussi toutes les séries de cet entraînement et votre meilleure performance antérieure pour chaque exercice. Les noms que vous donnez à vos entraînements, exercices et activités sont envoyés tels que vous les avez saisis; n’y mettez donc rien de personnel. Jamais votre adresse courriel, le nom de votre compte ou votre nom d’utilisateur, les données de vos amis, votre nombre de pas ni vos parcours. Le coach est désactivé tant que vous ne l’activez pas; son activation vous demande un consentement distinct, nomme Anthropic et énumère ce qui est envoyé. Le désactiver (sur l’écran du coach, ou dans Confidentialité et mentions légales, même après la fin de Pro) supprime vos échanges, ses notes et ses bilans, et plus rien n’est envoyé. La façon dont le coach traite les messages portant sur l’automutilation ou une crise est décrite (en anglais) à https://bluestemsoftware.com/rust-strength/coach-safety.html

**Nous demandons d’abord votre consentement.** Avant que vous puissiez utiliser l’application, nous vous demandons d’accepter, séparément des Conditions d’utilisation, que nous utilisions vos renseignements sur la santé comme le décrit cette politique. Enregistrer votre entraînement et votre santé est la raison d’être de l’application; elle ne peut donc pas fonctionner sans ce consentement. Vous pouvez le retirer à tout moment en supprimant les renseignements ou votre compte (section 8). Retirer votre consentement ne change rien à ce que nous avons fait auparavant.

**Votre journal alimentaire est privé.** Rien de son contenu n’est montré à vos amis, dans le fil, au classement ni sur les cartes de partage. Le seul lien avec le reste de l’application est que votre pesée la plus récente devient votre poids corporel, qui reste privé lui aussi.

**Nous ne les vendons pas, ne les partageons pas à des fins publicitaires et ne les utilisons à aucune autre fin que le fonctionnement de l’application.** Ils ne sont visibles par une autre personne que là où vous avez choisi de les partager (voir la section 4).

## 3. Utilisation des renseignements

- Pour créer et sécuriser votre compte
- Pour conserver et afficher votre historique d’entraînement
- Pour calculer votre charge maximale estimée sur une répétition et suggérer des charges
- Pour calculer les statistiques, les séquences, les trophées et le schéma corporel hebdomadaire
- Pour enregistrer les courses et afficher vos parcours, temps intermédiaires, records et historique de course, pour annoncer à voix haute votre distance et votre allure pendant une course, et pour compter vos pas
- Pour tenir votre journal alimentaire : rechercher des aliments, additionner les calories et les nutriments, estimer un objectif calorique, et afficher vos rapports et l’évolution de votre poids
- Pour faire fonctionner la fonctionnalité d’amis à laquelle vous choisissez de participer, y compris le fil et les réactions
- Pour montrer une photo d’entraînement que vous ajoutez aux personnes qui peuvent voir cet entraînement, après l’avoir vérifiée automatiquement
- Pour répondre à vos questions dans le coach IA et rédiger ses notes d’entraînement et ses bilans hebdomadaires, si vous l’activez
- Pour calculer vos XP (points d’expérience), votre niveau et vos badges à partir des totaux ci-dessus
- Pour examiner les signalements d’abus
- Pour assurer le fonctionnement et la sécurité du service

Nous n’utilisons pas vos renseignements à des fins publicitaires, et nous ne prenons à votre sujet aucune décision automatisée produisant des effets juridiques ou des effets similaires importants. L’application calcule certaines choses à partir de ce que vous enregistrez, comme les suggestions de charge, un objectif calorique, les conseils du coach, votre niveau et vos trophées, uniquement pour vous les montrer, et vous êtes libre de ne pas en tenir compte. La vérification automatique des photos décide seulement si une photo est publiée; si elle en refuse une, vous pouvez nous écrire à ce sujet.

## 4. Ce que les autres peuvent voir

Les fonctionnalités sociales sont **à adhésion volontaire**. Tant que vous n’avez pas choisi de nom d’utilisateur et ajouté un ami, personne ne peut rien voir.

- **Toute personne connectée** peut rechercher des noms d’utilisateur et des noms affichés, mais seulement pour les comptes qui ont choisi leur propre pseudonyme. Rien d’autre n’est visible.
- **Les amis acceptés** peuvent voir votre nom d’utilisateur, votre nom affiché, vos trophées, vos badges, votre niveau, votre séquence, votre régularité, votre nombre total d’entraînements, votre volume total, votre nombre total de répétitions et de séries, votre temps total d’entraînement, vos totaux d’activité, la distance totale que vous avez courue, votre nombre d’amis, le nombre de réactions reçues par vos publications, les trophées que vous avez choisi d’afficher à côté de votre nom, vos totaux de pas quotidiens si vous les partagez, vos records personnels par exercice (pour les exercices au poids du corps ou assistés, seulement vos répétitions : ils s’affichent « BW », jamais un poids), les dates de vos entraînements, et si vous consignez en livres ou en kilogrammes (pour que les totaux puissent être comparés équitablement).
- **Le classement** vous classe, vous et vos amis acceptés, selon la séquence en cours, le poids total soulevé, le temps d’entraînement, la régularité, le temps d’activité, la distance courue et, pour les personnes qui les partagent, les pas quotidiens. Il n’utilise que les chiffres énumérés ci-dessus, et n’y figurent que vous et vos amis acceptés.
- **Les amis acceptés voient aussi un résumé de chaque séance dans le fil et sur votre profil** (voir ci-dessous), avec sa photo d’entraînement si vous en avez ajouté une.
- **Personne** ne peut voir votre adresse courriel, votre poids corporel, vos notes, vos séances planifiées, vos jours de repos, vos zones de confidentialité, vos parcours sauvegardés, vos nombres de pas (sauf si vous partagez vos pas quotidiens), le parcours complet d’une course, les séries individuelles d’un entraînement ni quoi que ce soit dans votre journal alimentaire. Les jours de repos que vous marquez maintiennent bien votre séquence et comptent dans votre régularité, de sorte que ces deux chiffres en tiennent compte, mais les jours eux-mêmes ne sont jamais montrés à personne.

### Le fil des amis

**Le partage est désactivé au départ.** Les nouveaux comptes ne publient rien dans le fil. Lorsque vous acceptez votre premier ami, l’application vous demande une seule fois si vous voulez partager vos séances avec vos amis, et vous pouvez changer votre réponse à tout moment dans Profile, sous « Sharing with friends ».

Tant que le partage est activé, un résumé de chaque entraînement que vous terminez ou de chaque activité que vous consignez, y compris ceux qui précèdent l’activation du partage, apparaît dans le fil des amis que vous avez acceptés, et sur votre profil, où ils peuvent le consulter plus tard. Un résumé comprend :

- le nom de la séance ou de l’activité, et le moment où elle a eu lieu
- sa durée
- le poids total déplacé, les séries et les répétitions
- les exercices effectués, par leur nom
- le nombre de records personnels établis
- pour une activité, sa distance si vous en avez enregistré une, et pour une course, son allure
- pour un entraînement, la photo que vous y avez ajoutée, le cas échéant

**Les séries individuelles ne sont jamais partagées** : ni la charge, ni les répétitions, ni le RPE d’une série, ni vos notes.

### Les courses dans le fil

Chaque course a ses propres interrupteurs de partage, et l’écran Running settings fixe la valeur par défaut pour les nouvelles courses :

- **Share to friends’ feed.** Activé par défaut pour chaque course, mais aucune course n’arrive dans le fil tant que « Show my sessions in the feed » est désactivé. Si vous le désactivez pour une course, cette course n’est visible que par vous.
- **Show the map to friends.** Vous faites ce choix sur l’écran d’enregistrement pour chaque course, et il est **désactivé** au départ, sauf si vous changez la valeur par défaut dans Running settings. Lorsqu’il est désactivé, vos amis voient votre distance, votre temps et votre allure, mais pas l’endroit où vous avez couru. Vous voyez toujours le tracé de vos propres courses. Si vous l’activez, vos amis voient un tracé simplifié du parcours, dont les 200 premiers et les 200 derniers mètres sont toujours retirés, de même que toute partie du départ ou de l’arrivée située dans l’une de vos zones de confidentialité. Ce retrait se fait sur notre serveur, de sorte que le parcours complet n’atteint jamais le téléphone de qui que ce soit d’autre. Un parcours qui traverse une zone de confidentialité en son milieu y est quand même affiché : les zones masquent l’endroit où une course commence et se termine, pas l’endroit où elle passe.

Vos amis peuvent réagir à une publication. Vous voyez combien de réactions de chaque type une publication a reçues, mais **pas qui les a laissées**.

**Photos d’entraînement.** Une photo que vous ajoutez à un entraînement est vue exactement par les personnes qui peuvent voir cet entraînement : vous, et vos amis acceptés tant que vous partagez vos séances, sauf si l’un de vous a bloqué l’autre. Vos amis de moins de 18 ans peuvent aussi la voir. Si vous cessez de partager, retirez un ami ou bloquez quelqu’un, cette personne ne peut plus l’ouvrir, mais un lien que son téléphone a déjà reçu peut continuer de fonctionner pendant un court moment, et son téléphone peut garder une copie de ce qu’il a déjà affiché. Un ami peut signaler une photo avec le bouton ••• de la publication : la photo lui est alors masquée immédiatement et nous est envoyée pour examen, comme le décrivent les Conditions.

**Vous pouvez désactiver ceci.** Dans Profile, sous « Sharing with friends », désactivez « Show my sessions in the feed » et vos séances cessent immédiatement d’apparaître pour tout le monde, dans le fil et sur votre profil. Les autres fonctionnalités d’amis continuent de fonctionner.

Vous pouvez retirer un ami ou bloquer quelqu’un à tout moment. Le blocage supprime toute amitié existante et vous cache l’un à l’autre dans la recherche.

### Cartes de partage

Après un entraînement ou une course, vous pouvez créer une carte-image à partager, par exemple sur Instagram, dans Messages ou dans vos Photos. **La carte est créée sur votre téléphone et rien à son sujet ne nous est transmis.** Elle n’est partagée que si vous touchez Share ou Save to Photos, et seulement avec l’application ou la personne que vous choisissez. Une fois que vous l’avez partagée, ce qu’il en advient dépend de vous et du service auquel vous l’avez envoyée, selon les conditions propres à ce service.

- Une **carte d’entraînement** affiche le nom de la séance, sa date et sa durée, le poids total soulevé, les séries, les répétitions, le nombre d’exercices, vos records personnels, les groupes musculaires sollicités, ainsi que le nombre de séries et la meilleure série de chaque exercice.
- Une **carte de course** affiche le nom de la course, sa date, sa distance, son temps, son allure, son dénivelé positif, ses temps intermédiaires et ses meilleurs efforts. Si vous activez « Show the route » (désactivé au départ), elle affiche aussi la forme du parcours, sans fond de carte, écourtée au moins autant que pour les amis (les 200 premiers et les 200 derniers mètres, ainsi que toute partie du départ ou de l’arrivée située dans vos zones de confidentialité, sont retirés). Ce retrait se fait sur votre téléphone avant la création de l’image.

## 5. Avec qui nous partageons des renseignements

Nous ne vendons pas vos renseignements personnels et nous ne les partageons pas à des fins de publicité comportementale intercontextuelle (cross-context behavioral advertising).

Nous faisons appel aux fournisseurs de services suivants :

| Fournisseur | Ce qu’il fait | Ce qu’il reçoit |
|---|---|---|
| Supabase | Base de données, authentification et hébergement | Vos identifiants de connexion et toutes les données de l’application décrites ci-dessus |
| Resend | Envoie les codes de confirmation de votre adresse courriel et de réinitialisation de votre mot de passe, à partir de support@bluestemsoftware.com | Votre adresse courriel et le contenu du courriel, y compris le code à usage unique, lorsque vous vous inscrivez ou demandez à réinitialiser votre mot de passe |
| Zoho Mail | Héberge notre boîte de soutien, support@bluestemsoftware.com, qui reçoit aussi toute réponse à un courriel de code | Tout courriel que vous nous envoyez |
| Google (Gmail) | Reçoit les courriels envoyés à notre ancienne adresse, ruststrengthsupport@gmail.com, qu’affichent les anciennes versions de l’application | Tout courriel que vous envoyez à cette adresse |
| Apple (« Se connecter avec Apple ») | Vous connecte, si vous choisissez cette option | Apple confirme votre compte Apple et nous transmet votre adresse courriel (ou votre adresse de relais privée) et un identifiant de compte. Lorsque vous supprimez votre compte, nous demandons à Apple de mettre fin à l’accès de l’application à votre compte Apple |
| Google (« Se connecter avec Google ») | Vous connecte, si vous choisissez cette option | Google confirme votre compte Google et nous transmet votre adresse courriel et un identifiant de compte, ainsi que votre nom et le lien vers votre photo de profil, que nous supprimons |
| Apple (Plans) | Affiche les cartes dans l’application sur iPhone | Les demandes de carte de la zone affichée à l’écran, qui, comme toute connexion, comprennent votre adresse IP. Pas votre compte, ni vos parcours, qui sont tracés sur votre téléphone |
| Google (Maps) | Affiche les cartes dans l’application sur Android | Les demandes de carte de la zone affichée à l’écran, qui, comme toute connexion, comprennent votre adresse IP, ainsi que ce que le SDK Maps de Google recueille pour lui-même : vos déplacements et zooms sur la carte, des détails sur les plantages et des diagnostics comme le modèle de votre appareil et votre version d’Android, et son propre identifiant aléatoire pour compter les utilisateurs. Pas votre compte, ni vos parcours, qui sont tracés sur votre téléphone |
| Open Food Facts, une base de données alimentaire sans but lucratif | Recherche les aliments emballés pour le journal alimentaire | Lorsque vous lisez ou saisissez un code-barres, ou recherchez un aliment emballé : le code-barres ou les mots recherchés, envoyés directement depuis votre téléphone. Comme toute connexion, cela comprend votre adresse IP. La demande nomme l’application, pas vous. Pas votre compte, votre journal ni quoi que ce soit d’autre que vous avez consigné |
| RevenueCat | Fait fonctionner Rust Strength Pro : affiche les forfaits, vérifie les achats auprès d’Apple ou de Google Play, indique à l’application si vous avez Pro, et fournit l’écran qui permet de gérer votre forfait et d’obtenir de l’aide pour un achat | Votre identifiant de compte aléatoire, les détails d’achat décrits à la section 1, les mois gratuits de Pro que nous vous accordons pour avoir invité des amis (la fin de chacun), les renseignements techniques sur l’application et votre appareil nécessaires au traitement des achats (comme la version de l’application, le système d’exploitation, ainsi que le pays et la devise de votre compte App Store ou Google Play), et tout ce que vous choisissez de répondre dans son écran d’aide à l’achat, par exemple la raison de votre annulation. Pas votre entraînement, vos courses ni aucune autre donnée de l’application. L’application associe votre compte à RevenueCat lorsque vous vous connectez, pour que RevenueCat puisse déterminer si vous avez Pro |
| Anthropic | Rédige les réponses, les notes et les bilans du coach IA, si vous avez Rust Strength Pro et activez le coach, ainsi que l’unique note d’entraînement gratuite sans Pro si vous activez le coach pour l’obtenir. Vérifie chaque photo d’entraînement avant que vos amis ne la voient, si vous ajoutez des photos | Pour le coach : le résumé de votre entraînement, de vos courses, de votre journal alimentaire et de vos pesées décrit à la section 2, votre message et vos échanges récents avec le coach, et si vous avez dit avoir 18 ans ou plus. Pour la vérification des photos : la photo, sans les renseignements de votre compte. Pas votre adresse courriel, le nom de votre compte, votre nom d’utilisateur ni les données de qui que ce soit d’autre |

Supabase, Google, RevenueCat et Anthropic traitent ces renseignements pour notre compte, selon leurs propres conditions de sécurité et de confidentialité. Anthropic n’utilise pas ces renseignements pour entraîner ses modèles et les supprime dans les 30 jours, sauf s’il doit les conserver plus longtemps pour faire respecter sa politique d’utilisation (jusqu’à 2 ans pour un contenu signalé) ou si la loi l’exige. Apple traite les demandes de carte et les paiements sur iPhone, ainsi que « Se connecter avec Apple », selon la politique de confidentialité d’Apple; Google traite les demandes de carte et les paiements sur Android, ainsi que « Se connecter avec Google », selon la politique de confidentialité de Google; Open Food Facts traite les recherches selon ses propres conditions. Nous pouvons aussi communiquer des renseignements si la loi l’exige, ou pour enquêter sur un abus ou protéger la sécurité d’une personne.

**Sites de recettes.** Si vous importez une recette à partir d’un lien, votre téléphone charge lui-même cette page, comme le ferait un navigateur, de sorte que le site Web que vous avez choisi reçoit la demande et votre adresse IP. Le lien ne nous est pas transmis.

**Données alimentaires que nous détenons.** Le catalogue des aliments courants provient de USDA FoodData Central et est stocké sur nos serveurs, de sorte qu’une recherche dans ce catalogue n’envoie rien à l’USDA. Les recherches sont envoyées à notre base de données pour trouver les aliments correspondants et ne sont pas enregistrées avec votre compte.

Nous n’utilisons **aucun** service de publicité, de signalement de plantages ou de pistage, ni aucun outil d’analyse autre que les chiffres d’abonnement que RevenueCat nous présente, comme le nombre de personnes qui s’abonnent ou qui annulent.

## 6. Lieu de stockage des renseignements

**Sur les serveurs de notre fournisseur.** Sur l’infrastructure hébergée de Supabase, aux États-Unis. Les données sont transmises par des connexions chiffrées (HTTPS/TLS) et l’accès est restreint au niveau de la base de données de sorte que, par défaut, vous ne pouvez lire et écrire que vos propres lignes de données.

**Sur votre propre téléphone.** Pour que l’application continue de fonctionner dans une salle d’entraînement sans signal, une copie de votre entraînement récent et de votre journal alimentaire est conservée sur votre appareil, ainsi que tout ce que vous consignez hors ligne et qui n’a pas encore atteint le serveur. Une course en cours d’enregistrement, y compris ses points de localisation, est conservée sur votre téléphone jusqu’à ce que vous la sauvegardiez ou l’abandonniez, pour qu’elle ne soit pas perdue si l’application se ferme. Cette copie se trouve dans le stockage privé de l’application, que le système d’exploitation garde séparé des autres applications et protège par le code d’accès de votre appareil. Elle est supprimée lorsque vous vous déconnectez, lorsque vous supprimez votre compte et lorsque vous supprimez l’application.

## 7. Durée de conservation

Nous conservons vos données tant que votre compte existe. Lorsque vous supprimez votre compte, vos données sont supprimées immédiatement et définitivement, sauf les fichiers des photos d’entraînement, comme indiqué ci-dessous, et le lien de parrainage décrit à la section 8, qui reste sans votre compte (voir la section 8). La copie hors ligne sur votre téléphone est effacée en même temps, et la suppression de l’application l’efface aussi. Les copies de sauvegarde et les journaux de serveur détenus par notre fournisseur peuvent subsister pendant une courte période par la suite, selon le calendrier de conservation de ce fournisseur.

Vos échanges avec le coach IA, ses notes et ses bilans sont conservés jusqu’à ce que vous les supprimiez, désactiviez le coach ou supprimiez votre compte. Le relevé de chaque réponse du coach, qui sert aux limites de messages, est conservé tant que votre compte existe. Anthropic n’utilise pas ces renseignements pour entraîner ses modèles et les supprime dans les 30 jours, sauf s’il doit les conserver plus longtemps pour faire respecter sa politique d’utilisation (jusqu’à 2 ans pour un contenu signalé) ou si la loi l’exige.

**Photos d’entraînement.** Lorsque vous retirez une photo, elle disparaît de votre entraînement. Nous supprimons généralement le fichier dans les heures qui suivent. Ce délai peut être plus long pour les fichiers temporaires, les vérifications interrompues ou les suppressions qui ont échoué. Nous pouvons conserver la photo et les renseignements liés au compte ou au signalement pour examiner un incident ou respecter une obligation légale, même après la suppression du compte. Les liens déjà créés et les copies en cache peuvent rester accessibles pendant un certain temps. Nous conservons le résultat de la vérification tant que le fichier figure dans notre registre. Une fois le fichier retiré du registre, le nettoyage périodique supprime les résultats de vérification datant de plus de 30 jours. Une fois une photo signalée ou retenue examinée, nous supprimons nos notes à son sujet, y compris l’identité de la personne qui l’a publiée et de celle qui l’a signalée, dans un délai de 180 jours. Une photo conservée comme preuve dans un cas grave est gardée, avec les autres photos du compte et leurs détails, jusqu’à la clôture du dossier et tant que la loi l’exige. Ce qu’Anthropic fait des photos qu’il vérifie est décrit à la section 5.

## 8. Suppression de votre compte et de vos données

Vous pouvez supprimer votre compte depuis l’application : **Profile → Privacy & legal → Delete account**.

Cela supprime définitivement votre compte, votre profil, vos entraînements, vos séries, vos activités, vos courses et leurs parcours, vos meilleurs efforts, vos zones de confidentialité, vos parcours sauvegardés, vos paramètres de course, vos totaux de pas quotidiens, vos jours de repos, vos préréglages, vos séances planifiées, vos salles d’entraînement, vos appareils, vos exercices personnalisés, vos amitiés, vos blocages, vos badges, les réactions que vous avez laissées, les signalements que vous avez faits, votre journal alimentaire (entrées, aliments, recettes, repas sauvegardés, notes de journée, eau, pesées, objectifs nutritionnels et paramètres), vos échanges avec le coach IA, ses notes, ses bilans et leur relevé d’utilisation, vos photos d’entraînement et les résultats de leur vérification, les mois gratuits obtenus en invitant des amis, et notre dossier sur votre abonnement. Les photos d’entraînement disparaissent immédiatement et les fichiers photo sont généralement supprimés en quelques heures; les photos signalées, retenues ou conservées comme preuve sont gardées comme indiqué à la section 7. La suppression d’un entraînement ou d’une activité supprime aussi les réactions que d’autres personnes y ont laissées. Si vous avez indiqué qui vous a invité, votre compte est retiré de ce lien, mais le lien lui-même reste, avec les dates où vous l’avez indiqué et où vous avez compté, afin qu’un ami qui comptait déjà pour la personne qui vous a invité continue de compter pour elle; il ne mène plus à vous. Nous demandons aussi à RevenueCat de supprimer son dossier vous concernant et, si vous utilisez « Se connecter avec Apple », nous demandons à Apple de mettre fin à l’accès de l’application à votre compte Apple (Apple vous demande d’abord de confirmer une dernière fois). Apple ou Google conserve son propre dossier de vos achats selon sa politique de confidentialité. **Cette suppression est irréversible et nous ne pouvons pas restaurer vos données.**

**Supprimer votre compte n’annule pas un abonnement Rust Strength Pro.** Annulez-le d’abord : sur iPhone dans Réglages > votre nom > Abonnements, sinon Apple continuera de vous facturer; sur Android dans l’application Play Store > votre profil > Paiements et abonnements > Abonnements, sinon Google Play continuera de vous facturer.

Vous pouvez aussi télécharger d’abord tout ce que nous détenons à votre sujet : **Profile → Privacy & legal → Download my data**.

Si vous ne pouvez pas accéder à l’application, écrivez à support@bluestemsoftware.com à partir de l’adresse courriel de votre compte et nous traiterons votre demande.

## 9. Vos droits en matière de vie privée

Selon l’endroit où vous habitez, vous pouvez avoir le droit de savoir ce que nous recueillons, d’en obtenir une copie, de le corriger, de le supprimer et de ne pas subir de discrimination pour avoir exercé ces droits. Les résidents de la Californie ont ces droits en vertu de la CCPA/CPRA (lois californiennes sur la protection de la vie privée des consommateurs).

**Nous ne vendons ni ne partageons de renseignements personnels**, il n’y a donc aucune option de retrait à exercer.

Les outils d’exportation et de suppression intégrés à l’application répondent immédiatement aux demandes d’accès et de suppression. Pour toute autre demande, communiquez avec nous à support@bluestemsoftware.com. Nous ne vous traiterons pas différemment parce que vous avez fait une demande.

## 10. Enfants

L’application Rust Strength n’est pas destinée aux enfants de moins de 13 ans, de moins de 14 ans au Canada, ou de moins de 16 ans dans l’Union européenne, en Islande, au Liechtenstein et en Norvège. Vous devez confirmer que vous avez l’âge requis pour créer un compte ou, si vous vous connectez avec Apple ou Google, avant de pouvoir utiliser l’application. L’application demande l’âge le plus élevé lorsque la région de votre téléphone est réglée sur l’un de ces pays. Nous ne recueillons pas sciemment de renseignements auprès d’enfants qui n’ont pas atteint ces âges. Si vous croyez qu’un tel enfant a créé un compte, écrivez à support@bluestemsoftware.com et nous le supprimerons. Nous respectons la loi américaine sur la protection de la vie privée des enfants en ligne (COPPA) et les lois sur la protection des renseignements des enfants des autres pays où l’application est offerte en tenant les enfants qui n’ont pas atteint ces âges à l’écart de l’application.

**Le coach IA et les moins de 18 ans.** Le coach vous demande si vous avez 18 ans ou plus. Si vous répondez que non, il fonctionne en mode limité : il aide pour l’entraînement, la technique et une bonne alimentation, mais ne donne aucun nombre de calories ni aucun conseil de réduction des calories ou de perte de poids. Nous conservons cette réponse (oui ou non), et non votre date de naissance. Les agents conversationnels d’IA ne conviennent pas forcément à toutes les personnes de moins de 18 ans; nous suggérons donc qu’un parent ou un tuteur aide à décider de l’utiliser ou non.

**Photos d’entraînement et moins de 18 ans.** Vous devez déclarer avoir 18 ans ou plus pour ajouter une photo d’entraînement. Les personnes de moins de 18 ans peuvent voir les photos publiées par leurs amis, mais ne peuvent pas en ajouter. Nous conservons cette réponse, et non votre date de naissance.

## 11. Sécurité

Les mots de passe sont hachés par notre fournisseur d’authentification et ne sont jamais conservés sous une forme lisible. Tout le trafic utilise HTTPS/TLS. L’accès à la base de données est restreint à chaque utilisateur par la sécurité au niveau des lignes. Votre session, la copie hors ligne de votre entraînement et toute course en cours décrites à la section 6 sont conservées dans le stockage privé de l’application sur votre propre appareil et sont effacées lorsque vous vous déconnectez.

Aucun système n’est parfaitement sûr, et nous ne pouvons pas garantir une sécurité absolue.

## 12. Modifications

Si nous modifions cette politique de façon importante, nous mettrons à jour la date ci-dessus et vous demanderons d’accepter la nouvelle version dans l’application.

## 13. Si vous habitez à l’extérieur des États-Unis

Tout ce qui précède s’applique où que vous habitiez. Cette section ajoute ce que la loi de certains autres pays nous demande de vous dire.

**Vos renseignements sont stockés aux États-Unis.** Supabase les y conserve pour nous (section 6), et les fournisseurs de la section 5 sont des entreprises américaines. Le droit américain peut protéger vos renseignements moins bien que le droit de l’endroit où vous habitez. Nous leur appliquons cette politique, où qu’ils se trouvent.

### Nouvelle-Zélande

Nous traitons vos renseignements conformément à la Privacy Act 2020 (loi néo-zélandaise de 2020 sur la protection des renseignements personnels).

- **Qui les recueille et les détient :** Bluestem Software LLC, 308 6th St W, Park River, ND 58270. Supabase les stocke pour notre compte.
- **Ce que nous recueillons, pourquoi, et qui y a accès :** sections 1 à 5. Votre adresse courriel est nécessaire pour créer un compte. Tout le reste est facultatif; ne pas le fournir signifie seulement que la fonctionnalité qui l’utilise ne fonctionne pas.
- **Accès et correction :** vous pouvez consulter et télécharger vos renseignements à tout moment (**Profile → Privacy & legal → Download my data**) et en modifier la plupart dans l’application. Pour toute autre demande, ou pour faire corriger quelque chose, écrivez à support@bluestemsoftware.com. Nous répondrons dans un délai de 20 jours ouvrables.
- **Plaintes :** écrivez-nous d’abord. Si la réponse ne vous satisfait pas, vous pouvez porter plainte auprès du Privacy Commissioner (commissaire néo-zélandais à la protection de la vie privée) : https://www.privacy.org.nz
- **Atteintes :** si une atteinte à la vie privée est susceptible de vous causer un préjudice grave, nous vous en informerons, de même que le Privacy Commissioner, dès que possible.

### Australie

Nous traitons vos renseignements conformément aux Australian Privacy Principles (principes australiens de protection de la vie privée) de la Privacy Act 1988 (loi australienne de 1988 sur la protection de la vie privée).

- **Qui nous sommes :** Bluestem Software LLC, 308 6th St W, Park River, ND 58270, support@bluestemsoftware.com.
- **Les renseignements sur la santé** (section 2) sont des renseignements sensibles. Nous ne les recueillons qu’avec votre consentement, que vous donnez en les saisissant, et nous ne les utilisons que pour les fonctionnalités qui en ont besoin. Vous pouvez retirer votre consentement en supprimant ces renseignements ou votre compte (section 8).
- **Vous n’avez pas à donner votre vrai nom.** Votre compte commence avec un pseudonyme aléatoire, et l’application ne demande jamais votre nom.
- **À l’étranger :** vos renseignements sont stockés et traités aux États-Unis (voir ci-dessus).
- **Accès et correction :** comme pour la Nouvelle-Zélande ci-dessus. Nous répondrons dans un délai de 30 jours.
- **Plaintes :** écrivez-nous et nous vous répondrons dans un délai de 30 jours. Si la réponse ne vous satisfait pas, vous pouvez porter plainte auprès de l’Office of the Australian Information Commissioner (commissariat australien à l’information) : https://www.oaic.gov.au
- **Atteintes :** si une atteinte aux données est susceptible de vous causer un préjudice grave, nous vous en informerons, de même que le commissaire.

### Canada

Nous traitons vos renseignements conformément à la Loi sur la protection des renseignements personnels et les documents électroniques (LPRPDE) et, si vous habitez au Québec, à la Loi sur la protection des renseignements personnels dans le secteur privé.

- **Personne responsable :** notre responsable de la protection des renseignements personnels (Privacy Officer), Bluestem Software LLC, 308 6th St W, Park River, ND 58270, support@bluestemsoftware.com. Cette personne veille à la protection de vos renseignements personnels et répond à vos questions et à vos demandes.
- **Consentement :** nous utilisons vos renseignements uniquement aux fins décrites aux sections 2 et 3. Vous donnez un consentement exprès à notre utilisation de vos renseignements sur la santé avant de pouvoir utiliser l’application (section 2). Vous pouvez retirer votre consentement à tout moment en supprimant les renseignements ou votre compte; les fonctionnalités qui les utilisent cessent alors de fonctionner.
- **Confidentialité par défaut :** les nouveaux comptes commencent avec le partage avec les amis désactivé, et rien de ce que vous consignez n’est montré à qui que ce soit tant que vous ne choisissez pas de le partager (section 4).
- **Hors du Québec et du Canada :** vos renseignements sont stockés aux États-Unis (voir ci-dessus). Avant de communiquer à l’extérieur du Québec les renseignements des résidents du Québec, nous avons évalué la protection dont ils y bénéficient.
- **Vos droits :** vous pouvez demander quels renseignements nous détenons et comment nous les utilisons, y accéder et les faire rectifier, et retirer votre consentement. Au Québec, vous pouvez aussi obtenir vos renseignements dans un format technologique structuré et couramment utilisé, ce que fournit **Download my data**. Nous répondrons dans un délai de 30 jours.
- **Plaintes :** écrivez-nous d’abord. Vous pouvez aussi porter plainte auprès du Commissariat à la protection de la vie privée du Canada (https://www.priv.gc.ca) ou, au Québec, de la Commission d’accès à l’information (https://www.cai.gouv.qc.ca).
- **Âge :** vous devez avoir au moins 14 ans pour utiliser l’application au Canada, parce que la loi du Québec exige le consentement d’un parent pour recueillir des renseignements auprès d’un enfant de moins de 14 ans.
- **Atteintes :** si une atteinte crée un risque réel de préjudice grave pour vous (ou, au Québec, un risque de préjudice sérieux), nous vous en informerons, de même que le commissaire ou la Commission.
- **En français :** cette politique et les Conditions d’utilisation existent en français et en anglais, et les deux versions font également foi. La version anglaise se trouve à https://bluestemsoftware.com/rust-strength/privacy.html et à https://bluestemsoftware.com/rust-strength/terms.html, ainsi que dans l’application sous **Profile → Privacy & legal**.

### Royaume-Uni, Union européenne, Islande, Liechtenstein et Norvège

Nous traitons vos renseignements conformément au RGPD du Royaume-Uni (UK GDPR) et au Règlement général sur la protection des données (RGPD) de l’Union européenne.

- **Responsable du traitement :** Bluestem Software LLC, 308 6th St W, Park River, ND 58270, support@bluestemsoftware.com.
- **Notre représentant au Royaume-Uni :** sera nommé ici avant que Rust Strength soit offert au Royaume-Uni.
- **Notre représentant dans l’Union européenne :** sera nommé ici avant que Rust Strength soit offert dans l’Union européenne.

Vous pouvez communiquer avec un représentant plutôt qu’avec nous pour toute question concernant vos renseignements.

**Pourquoi nous utilisons vos renseignements (nos bases juridiques) :**

| Ce que nous faisons | Base juridique |
|---|---|
| Créer votre compte et faire fonctionner les fonctionnalités que vous utilisez (sections 1 et 3), y compris Pro si vous l’achetez | C’est nécessaire pour vous fournir l’application pour laquelle vous avez créé un compte (contrat, article 6, paragraphe 1, point b)) |
| Utiliser vos renseignements sur la santé (section 2), y compris montrer des résumés de séances à vos amis si vous activez le partage | Votre consentement explicite (article 9, paragraphe 2, point a)) |
| Envoyer à Anthropic un résumé de vos renseignements sur la santé pour le coach IA (section 2) | Votre consentement explicite, donné lorsque vous activez le coach (article 9, paragraphe 2, point a)). Vous pouvez le retirer en désactivant le coach |
| Stocker et montrer les photos d’entraînement que vous ajoutez, et vérifier automatiquement chacune avant que vos amis ne la voient (sections 1 et 5) | C’est nécessaire pour vous fournir la fonctionnalité que vous avez choisi d’utiliser (contrat, article 6, paragraphe 1, point b)), et notre intérêt légitime à tenir les images nuisibles hors de l’application (article 6, paragraphe 1, point f)) |
| Assurer la sécurité du service, prévenir les abus et examiner les signalements | Notre intérêt légitime à assurer la sécurité de l’application et des personnes qui l’utilisent (article 6, paragraphe 1, point f)) |
| Tenir les registres exigés par la loi et répondre aux demandes licites des autorités | Obligation légale (article 6, paragraphe 1, point c)) |

- **Vos droits :** vous pouvez demander une copie de vos renseignements, les faire rectifier ou effacer, limiter l’utilisation que nous en faisons, les recevoir dans un format lisible par machine (**Download my data**) et vous opposer à ce que nous faisons sur la base de nos intérêts légitimes. Vous pouvez retirer votre consentement à tout moment, comme le décrit la section 2. Nous répondrons dans un délai d’un mois; si une demande est complexe, nous pourrons prendre jusqu’à deux mois de plus, et nous vous en informerons le cas échéant.
- **Plaintes :** communiquez d’abord avec nous ou avec notre représentant, si possible. Vous pouvez aussi porter plainte auprès d’une autorité de protection des données : au Royaume-Uni, l’Information Commissioner’s Office (https://ico.org.uk); dans l’Union européenne, en Islande, au Liechtenstein et en Norvège, l’autorité du lieu où vous habitez (liste à https://www.edpb.europa.eu/about-edpb/about-edpb/members_en).
- **Transferts vers les États-Unis :** l’entente de traitement des données de Supabase comprend les clauses contractuelles types de la Commission européenne et l’addenda du Royaume-Uni (UK Addendum) à ces clauses, qui établissent les protections dont vos renseignements continuent de bénéficier pendant qu’ils sont conservés aux États-Unis. Écrivez-nous pour en obtenir une copie. L’addenda sur le traitement des données d’Anthropic, qui fait partie de ses conditions commerciales, comprend les mêmes clauses pour ce que le coach IA et la vérification des photos lui envoient. Les autres fournisseurs de la section 5 reçoivent beaucoup moins de renseignements, selon leurs propres conditions.
- **Décisions automatisées :** nous n’en prenons aucune qui produise des effets juridiques à votre égard ou qui vous affecte de manière significative de façon similaire. Les suggestions de charge et les objectifs caloriques sont des calculs que vous êtes libre d’ignorer, et les conseils du coach sont des suggestions que vous êtes aussi libre d’ignorer. La vérification des photos décide seulement si une photo est publiée, et vous pouvez nous écrire si elle en refuse une.
- **Ce que vous devez nous fournir :** une adresse courriel, pour créer un compte, et les renseignements sur la santé que l’application enregistre, puisque leur enregistrement est la raison d’être de l’application. Tout le reste est facultatif.
- **Enfants :** vous devez avoir au moins 16 ans dans l’Union européenne, en Islande, au Liechtenstein et en Norvège, et au moins 13 ans au Royaume-Uni. Les nouveaux comptes commencent avec le partage désactivé.

## 14. Nous joindre

Bluestem Software LLC
308 6th St W, Park River, ND 58270
support@bluestemsoftware.com

Vous pouvez joindre notre responsable de la protection des renseignements personnels (Privacy Officer) à la même adresse.
