# 0005 – Base de production sur le serveur de l'application

- **Date :** 16 décembre 2026
- **Statut :** Accepté
- **Remplace :** la base managée Neon prévue pour la production dans [0003](0003-base-de-developpement.md) et [0004](0004-ecarts-techniques-assumes.md)

## Contexte

L'API interroge la base toutes les 30 secondes (notifications) et chaque minute (clôture des caisses). Une base Neon ne se mettrait donc jamais en veille. Or l'offre gratuite de Neon est limitée à 100 heures de calcul par mois, soit environ 400 heures à la plus petite puissance : la base serait suspendue après 16 à 17 jours.

## Décision

- **PostgreSQL 17 tourne sur le même serveur que l'API** (service `db`), sans port ouvert vers l'extérieur.
- **Sauvegarde quotidienne**, gardée 30 jours, avec une copie chiffrée chez un autre fournisseur.

## Conséquences

- Pas de quota ni d'abonnement supplémentaire, et des échanges très rapides entre l'API et la base.
- Les sauvegardes sont à notre charge : la copie extérieure doit être configurée et vérifiée avant l'ouverture.
- On revient à la dernière sauvegarde, pas à une heure précise : en cas de perte du serveur, jusqu'à une journée de saisie peut manquer.
- La base Neon de développement ne change pas.

**À revoir si** une journée de perte n'est plus acceptable (sauvegardes plus fréquentes, archivage continu ou base managée payante), ou si l'API doit tourner sur plusieurs serveurs.
