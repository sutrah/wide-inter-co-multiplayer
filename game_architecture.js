// ========== ARCHITECTURE DES JEUX MULTIJOUEURS ==========

/**
 * Classe de base pour tous les jeux multijoueurs
 * Nouveaux jeux : héritez de cette classe et ajoutez au registre
 */
class MultiplayerGame {
    constructor(config) {
        this.name = config.name;
        this.description = config.description;
        this.minPlayers = config.minPlayers || 2;
        this.maxPlayers = config.maxPlayers || 4;
        this.icon = config.icon || '🎮';
    }

    async init() { }
    async start() { }
    async update(poseData) { }
    async end() { }
}

/**
 * ========== BATTLE POSE ==========
 * Reproduis les poses avec ton corps le plus vite possible !
 */
class BattlePoseGame extends MultiplayerGame {
    constructor() {
        super({
            name: 'Battle Pose',
            description: 'Reproduis les poses avec ton corps ! Le plus rapide gagne des points.',
            minPlayers: 2,
            maxPlayers: 4,
            icon: '💪'
        });

        this.poses = [
            { name: '🙌 Bras en l\'air', check: this.checkArmsUp.bind(this) },
            { name: '👇 Touche le sol', check: this.checkTouchGround.bind(this) },
            { name: '🤸 Position T', check: this.checkTPosition.bind(this) },
            { name: '🦵 Squat profond', check: this.checkSquat.bind(this) },
            { name: '🦩 Jambe levée', check: this.checkOneLeg.bind(this) },
            { name: '⭐ Grande étoile', check: this.checkStar.bind(this) }
        ];

        this.currentRound = 0;
        this.maxRounds = 10;
        this.roundDuration = 5;
        this.currentPose = null;
        this.timer = 0;
        this.poseValidated = false;
    }

    async start() {
        // Initialiser l'état du jeu dans Firebase (seulement l'hôte)
        if (gameState.isHost) {
            const gameStateRef = window.dbRef(
                window.db,
                `rooms/${gameState.roomCode}/gameState`
            );
            await window.dbSet(gameStateRef, {
                currentRound: 0,
                currentPoseIndex: 0,
                timer: this.roundDuration,
                maxRounds: this.maxRounds,
                isActive: false
            });

            // Démarrer le premier round
            setTimeout(() => this.nextRound(), 1000);
        }

        // Tous les joueurs écoutent l'état du jeu
        this.listenToGameState();
    }

    listenToGameState() {
        const gameStateRef = window.dbRef(
            window.db,
            `rooms/${gameState.roomCode}/gameState`
        );

        let lastRound = 0;

        window.dbOnValue(gameStateRef, (snapshot) => {
            const state = snapshot.val();
            if (!state) return;

            // Détection d'un nouveau round
            if (state.currentRound !== lastRound) {
                lastRound = state.currentRound;
                this.poseValidated = false;
            }

            this.currentRound = state.currentRound;
            this.timer = state.timer;

            // Mise à jour de l'affichage
            document.getElementById('roundDisplay').textContent = `Round ${this.currentRound}/${this.maxRounds}`;
            document.getElementById('timerDisplay').textContent = this.timer;

            // Mise à jour de la pose actuelle
            if (state.currentPoseIndex !== undefined) {
                this.currentPose = this.poses[state.currentPoseIndex];

                // Afficher la nouvelle pose si le round vient de changer
                if (state.isActive && !this.poseValidated) {
                    const display = document.getElementById('challengeDisplay');
                    display.textContent = this.currentPose.name;
                    display.style.background = 'rgba(102, 126, 234, 0.95)';
                    display.classList.add('show');

                    setTimeout(() => display.classList.remove('show'), 2000);
                }
            }

            // Vérifier si le jeu est terminé
            if (this.currentRound > this.maxRounds) {
                this.end();
            }
        });
    }

    nextRound() {
        if (!gameState.isHost) return; // Seul l'hôte gère les rounds

        this.currentRound++;
        this.poseValidated = false;

        if (this.currentRound > this.maxRounds) {
            this.end();
            return;
        }

        // Réinitialiser la validation pour tous les joueurs
        const playersRef = window.dbRef(
            window.db,
            `rooms/${gameState.roomCode}/players`
        );
        window.dbOnValue(playersRef, (snapshot) => {
            const players = snapshot.val();
            if (!players) return;

            Object.keys(players).forEach(playerId => {
                const playerRef = window.dbRef(
                    window.db,
                    `rooms/${gameState.roomCode}/players/${playerId}`
                );
                window.dbUpdate(playerRef, { roundValidated: false });
            });
        }, { onlyOnce: true });

        // Choisir une pose aléatoire
        const poseIndex = Math.floor(Math.random() * this.poses.length);

        // Mettre à jour l'état du jeu dans Firebase
        const gameStateRef = window.dbRef(
            window.db,
            `rooms/${gameState.roomCode}/gameState`
        );
        window.dbUpdate(gameStateRef, {
            currentRound: this.currentRound,
            currentPoseIndex: poseIndex,
            timer: this.roundDuration,
            isActive: true
        });

        // Démarrer le timer
        this.updateTimer();
    }

    updateTimer() {
        if (!gameState.isHost) return; // Seul l'hôte gère le timer

        if (this.timer > 0) {
            this.timer--;

            const gameStateRef = window.dbRef(
                window.db,
                `rooms/${gameState.roomCode}/gameState`
            );
            window.dbUpdate(gameStateRef, { timer: this.timer });

            setTimeout(() => this.updateTimer(), 1000);
        } else {
            // Round terminé, prochain round
            const gameStateRef = window.dbRef(
                window.db,
                `rooms/${gameState.roomCode}/gameState`
            );
            window.dbUpdate(gameStateRef, { isActive: false });

            setTimeout(() => this.nextRound(), 500);
        }
    }

    async update(poseData) {
        if (!this.currentPose || !poseData || this.poseValidated) return;

        const isCorrect = this.currentPose.check(poseData);

        if (isCorrect) {
            this.poseValidated = true;

            // Marquer comme validé dans Firebase
            const playerRef = window.dbRef(
                window.db,
                `rooms/${gameState.roomCode}/players/${gameState.playerId}`
            );
            window.dbUpdate(playerRef, { roundValidated: true });

            // Calcul des points : plus c'est rapide, plus on gagne
            const points = this.timer * 2;
            this.addPoints(points);

            // Feedback visuel
            const display = document.getElementById('challengeDisplay');
            display.textContent = `✓ VALIDÉ ! +${points} pts`;
            display.style.background = 'rgba(40, 167, 69, 0.95)';
            display.classList.add('show');

            setTimeout(() => {
                display.classList.remove('show');
                display.style.background = 'rgba(102, 126, 234, 0.95)';
            }, 1000);
        }
    }

    // ========== VÉRIFICATIONS DES POSES ==========
    
    checkArmsUp(pose) {
        const lw = pose[15], rw = pose[16]; // Poignets
        const ls = pose[11], rs = pose[12]; // Épaules
        return lw && rw && lw.y < ls.y - 0.1 && rw.y < rs.y - 0.1;
    }

    checkTouchGround(pose) {
        const lw = pose[15], rw = pose[16]; // Poignets
        const lh = pose[23]; // Hanche gauche
        return (lw && lw.y > lh.y + 0.25) || (rw && rw.y > lh.y + 0.25);
    }

    checkTPosition(pose) {
        const lw = pose[15], rw = pose[16]; // Poignets
        const ls = pose[11], rs = pose[12]; // Épaules
        return lw && rw && 
               Math.abs(lw.y - ls.y) < 0.08 &&
               Math.abs(rw.y - rs.y) < 0.08 &&
               lw.x < ls.x - 0.15 && rw.x > rs.x + 0.15;
    }

    checkSquat(pose) {
        const lh = pose[23], lk = pose[25]; // Hanche et genou gauche
        return lh && lk && lh.y > 0.55;
    }

    checkOneLeg(pose) {
        const la = pose[27], ra = pose[28]; // Chevilles
        const lh = pose[23]; // Hanche
        return (la && la.y < lh.y - 0.1) || (ra && ra.y < lh.y - 0.1);
    }

    checkStar(pose) {
        const lw = pose[15], rw = pose[16]; // Poignets
        const la = pose[27], ra = pose[28]; // Chevilles
        const ls = pose[11], rs = pose[12]; // Épaules
        return lw && rw && la && ra &&
               lw.y < ls.y - 0.1 && rw.y < rs.y - 0.1 &&
               Math.abs(la.x - ra.x) > 0.25;
    }

    addPoints(points) {
        gameState.playerScore += points;
        document.getElementById('myScore').textContent = gameState.playerScore;
        
        // Mise à jour Firebase
        if (gameState.roomCode && gameState.playerId) {
            const playerRef = window.dbRef(
                window.db, 
                `rooms/${gameState.roomCode}/players/${gameState.playerId}`
            );
            window.dbUpdate(playerRef, { score: gameState.playerScore });
        }
    }

    async end() {
        // Afficher les résultats
        document.getElementById('resultOverlay').classList.add('show');
        this.showLeaderboard();
    }

    showLeaderboard() {
        const playersRef = window.dbRef(
            window.db, 
            `rooms/${gameState.roomCode}/players`
        );
        
        window.dbOnValue(playersRef, (snapshot) => {
            const players = snapshot.val();
            if (!players) return;

            const sorted = Object.entries(players)
                .map(([id, data]) => ({ id, ...data }))
                .sort((a, b) => b.score - a.score);

            const leaderboard = document.getElementById('leaderboard');
            leaderboard.innerHTML = '';

            sorted.forEach((player, index) => {
                const item = document.createElement('div');
                const classes = ['leaderboard-item'];
                if (index === 0) classes.push('first');
                else if (index === 1) classes.push('second');
                else if (index === 2) classes.push('third');
                
                item.className = classes.join(' ');
                
                const medal = index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `${index + 1}.`;
                
                item.innerHTML = `
                    <span>${medal} ${player.name}</span>
                    <span>${player.score} pts</span>
                `;
                leaderboard.appendChild(item);
            });
        }, { onlyOnce: true });
    }
}

// ========== REGISTRE DES JEUX ==========
// Pour ajouter un jeu : créez une classe qui hérite de MultiplayerGame, puis ajoutez-la ici
const availableGames = [
    new BattlePoseGame()
    // Futurs jeux :
    // new SimonSaysGame(),
    // new FreezeDanceGame(),
    // new SpeedChallengeGame(),
];

// ========== ÉTAT DU JEU ==========
const gameState = {
    currentGame: null,
    roomCode: null,
    playerId: null,
    playerName: null,
    playerScore: 0,
    isHost: false,
    pose: null,
    localStream: null
};

// ========== INITIALISATION ==========
window.onload = () => {
    displayGameList();
};

function displayGameList() {
    const gameList = document.getElementById('gameList');
    gameList.innerHTML = '';

    availableGames.forEach((game, index) => {
        const gameItem = document.createElement('div');
        gameItem.className = 'game-item';
        gameItem.onclick = () => selectGame(index);
        gameItem.innerHTML = `
            <h3>${game.icon} ${game.name}</h3>
            <p>${game.description}</p>
            <p style="margin-top: 10px; font-size: 0.85em; opacity: 0.7;">
                👥 ${game.minPlayers}-${game.maxPlayers} joueurs
            </p>
        `;
        gameList.appendChild(gameItem);
    });
}

function selectGame(index) {
    gameState.currentGame = availableGames[index];
    document.getElementById('roomSection').style.display = 'block';
}

function generateCode() {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// ========== CRÉATION / REJOINDRE UNE SALLE ==========

async function createRoom() {
    if (!gameState.currentGame) return;

    gameState.playerName = prompt('Ton nom ?') || 'Joueur';
    if (!gameState.playerName) return;
    
    gameState.roomCode = generateCode();
    gameState.playerId = 'p_' + Math.random().toString(36).substring(2, 11);
    gameState.isHost = true;

    console.log('Création salle:', gameState.roomCode);

    // Créer la salle dans Firebase
    const roomRef = window.dbRef(window.db, `rooms/${gameState.roomCode}`);
    await window.dbSet(roomRef, {
        game: gameState.currentGame.name,
        host: gameState.playerId,
        status: 'waiting',
        createdAt: Date.now()
    });

    // Ajouter le joueur
    await addPlayer();
    
    // Afficher la salle d'attente
    showWaitingRoom();
}

async function joinRoom() {
    const code = document.getElementById('roomCodeInput').value.toUpperCase().trim();
    if (!code || code.length !== 6) {
        alert('⚠️ Code invalide (6 caractères requis)');
        return;
    }

    gameState.roomCode = code;
    gameState.playerId = 'p_' + Math.random().toString(36).substring(2, 11);
    gameState.playerName = prompt('Ton nom ?') || 'Joueur';
    if (!gameState.playerName) return;

    const roomRef = window.dbRef(window.db, `rooms/${gameState.roomCode}`);

    window.dbOnValue(roomRef, async (snapshot) => {
        const room = snapshot.val();

        if (!room) {
            alert('❌ Salle introuvable');
            return;
        }

        if (room.status !== 'waiting') {
            alert('⚠️ La partie a déjà commencé');
            return;
        }

        // Récupérer le jeu de la salle
        const gameName = room.game;
        gameState.currentGame = availableGames.find(g => g.name === gameName);

        if (!gameState.currentGame) {
            alert('❌ Jeu non reconnu');
            return;
        }

        await addPlayer();
        showWaitingRoom();
    }, { onlyOnce: true });
}

async function addPlayer() {
    const playerRef = window.dbRef(
        window.db,
        `rooms/${gameState.roomCode}/players/${gameState.playerId}`
    );

    await window.dbSet(playerRef, {
        name: gameState.playerName,
        score: 0,
        roundValidated: false,
        joinedAt: Date.now()
    });
}

// ========== SALLE D'ATTENTE ==========

function showWaitingRoom() {
    console.log('Affichage salle d\'attente, code:', gameState.roomCode);
    
    // Masquer menu, afficher jeu
    document.getElementById('gameMenu').style.display = 'none';
    document.getElementById('gameContainer').style.display = 'flex';
    
    // Afficher la salle d'attente
    const waitingRoom = document.getElementById('waitingRoom');
    waitingRoom.style.display = 'block';
    
    // AFFICHER LE CODE
    const codeDisplay = document.getElementById('roomCodeDisplay');
    codeDisplay.textContent = gameState.roomCode;
    console.log('✅ Code affiché:', gameState.roomCode);

    // Écouter les joueurs
    const playersRef = window.dbRef(
        window.db, 
        `rooms/${gameState.roomCode}/players`
    );
    
    window.dbOnValue(playersRef, (snapshot) => {
        const players = snapshot.val();
        if (!players) return;

        const list = document.getElementById('waitingPlayers');
        list.innerHTML = '';

        Object.entries(players).forEach(([id, data]) => {
            const div = document.createElement('div');
            div.className = 'waiting-player';
            div.textContent = `${data.name} ${id === gameState.playerId ? '(Toi)' : ''}`;
            list.appendChild(div);
        });

        const count = Object.keys(players).length;
        const btn = document.getElementById('startGameBtn');
        
        if (gameState.isHost && count >= gameState.currentGame.minPlayers) {
            btn.disabled = false;
            btn.textContent = `🚀 Démarrer la partie (${count} joueurs)`;
        } else if (gameState.isHost) {
            btn.textContent = `En attente... (${count}/${gameState.currentGame.minPlayers} joueurs)`;
        } else {
            btn.textContent = `En attente de l'hôte... (${count} joueurs)`;
        }
    });

    // Écouter le statut de la salle
    const roomRef = window.dbRef(window.db, `rooms/${gameState.roomCode}`);
    window.dbOnValue(roomRef, (snapshot) => {
        const room = snapshot.val();
        if (room && room.status === 'playing') {
            document.getElementById('waitingRoom').style.display = 'none';
            initCamera();
        }
    });
}

async function startGameSession() {
    if (!gameState.isHost) return;

    const roomRef = window.dbRef(window.db, `rooms/${gameState.roomCode}`);
    await window.dbUpdate(roomRef, { status: 'playing' });
}

// ========== CAMÉRA & MEDIAPIPE ==========

async function initCamera() {
    try {
        const video = document.getElementById('gameVideo');
        const canvas = document.getElementById('gameCanvas');
        const ctx = canvas.getContext('2d');

        console.log('Initialisation caméra...');

        gameState.localStream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 } }
        });

        video.srcObject = gameState.localStream;
        
        video.onloadedmetadata = async () => {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            
            console.log('Caméra prête, démarrage MediaPipe...');
            
            await initPose(video, canvas, ctx);
            await gameState.currentGame.init();
            await gameState.currentGame.start();
        };

    } catch (error) {
        console.error('❌ Erreur caméra:', error);
        alert('Impossible d\'accéder à la caméra. Ferme les autres apps et réessaie.');
    }
}

async function initPose(video, canvas, ctx) {
    gameState.pose = new Pose({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`
    });

    gameState.pose.setOptions({
        modelComplexity: 1,
        smoothLandmarks: true,
        enableSegmentation: false,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5
    });

    gameState.pose.onResults((results) => {
        ctx.save();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(results.image, 0, 0, canvas.width, canvas.height);

        if (results.poseLandmarks) {
            drawSkeleton(ctx, results.poseLandmarks);
            gameState.currentGame.update(results.poseLandmarks);
        }

        ctx.restore();
    });

    async function sendFrame() {
        if (video.readyState === video.HAVE_ENOUGH_DATA) {
            await gameState.pose.send({image: video});
        }
        requestAnimationFrame(sendFrame);
    }
    
    sendFrame();
}

function drawSkeleton(ctx, landmarks) {
    // Connexions du squelette
    ctx.strokeStyle = '#00FF00';
    ctx.lineWidth = 4;
    
    const connections = [
        [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
        [11, 23], [12, 24], [23, 24], [23, 25], [24, 26],
        [25, 27], [26, 28]
    ];

    connections.forEach(([start, end]) => {
        const s = landmarks[start];
        const e = landmarks[end];
        if (s && e) {
            ctx.beginPath();
            ctx.moveTo(s.x * ctx.canvas.width, s.y * ctx.canvas.height);
            ctx.lineTo(e.x * ctx.canvas.width, e.y * ctx.canvas.height);
            ctx.stroke();
        }
    });

    // Points clés
    ctx.fillStyle = '#FF0000';
    landmarks.forEach(lm => {
        ctx.beginPath();
        ctx.arc(lm.x * ctx.canvas.width, lm.y * ctx.canvas.height, 5, 0, 2 * Math.PI);
        ctx.fill();
    });
}

// ========== QUITTER ==========

function quitGame() {
    // Arrêter la caméra
    if (gameState.localStream) {
        gameState.localStream.getTracks().forEach(track => track.stop());
    }

    // Supprimer le joueur de Firebase
    if (gameState.roomCode && gameState.playerId) {
        const playerRef = window.dbRef(
            window.db, 
            `rooms/${gameState.roomCode}/players/${gameState.playerId}`
        );
        window.dbRemove(playerRef);
    }

    // Réinitialiser l'interface
    document.getElementById('gameContainer').style.display = 'none';
    document.getElementById('gameMenu').style.display = 'flex';
    document.getElementById('roomSection').style.display = 'none';
    document.getElementById('resultOverlay').classList.remove('show');
    
    // Réinitialiser l'état
    gameState.roomCode = null;
    gameState.playerId = null;
    gameState.playerScore = 0;
    gameState.isHost = false;
}

console.log('✅ Game architecture chargée');
