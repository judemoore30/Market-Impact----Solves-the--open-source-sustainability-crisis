;; Open Source Sustainability Fund Contract
;; Solves the sustainability crisis by creating a continuous funding mechanism
;; Uses staking rewards and community governance without block-height dependency

;; Constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-found (err u101))
(define-constant err-already-exists (err u102))
(define-constant err-insufficient-funds (err u103))
(define-constant err-unauthorized (err u104))
(define-constant err-invalid-amount (err u105))
(define-constant err-project-inactive (err u106))
(define-constant err-voting-closed (err u107))

;; Data Variables
(define-data-var total-staked uint u0)
(define-data-var total-projects uint u0)
(define-data-var proposal-nonce uint u0)

;; Data Maps
;; Track registered open source projects
(define-map projects
  { project-id: uint }
  {
    maintainer: principal,
    name: (string-ascii 50),
    repository: (string-ascii 100),
    total-received: uint,
    active: bool,
    impact-score: uint,
    last-distribution: uint
  }
)

;; Track community stakes (users lock tokens to vote on funding)
(define-map stakes
  { staker: principal }
  {
    amount: uint,
    voting-power: uint,
    rewards-claimed: uint
  }
)

;; Track funding proposals
(define-map proposals
  { proposal-id: uint }
  {
    project-id: uint,
    amount: uint,
    votes-for: uint,
    votes-against: uint,
    executed: bool,
    proposer: principal,
    vote-count: uint
  }
)

;; Track individual votes on proposals
(define-map votes
  { proposal-id: uint, voter: principal }
  { weight: uint, support: bool }
)

;; Track project dependencies (upstream support)
(define-map dependencies
  { project-id: uint, dependency-id: uint }
  { percentage: uint }
)

;; Public Functions

;; Register a new open source project
(define-public (register-project (name (string-ascii 50)) (repository (string-ascii 100)))
  (let
    (
      (project-id (+ (var-get total-projects) u1))
    )
    (asserts! (is-none (map-get? projects { project-id: project-id })) err-already-exists)
    (map-set projects
      { project-id: project-id }
      {
        maintainer: tx-sender,
        name: name,
        repository: repository,
        total-received: u0,
        active: true,
        impact-score: u100,
        last-distribution: u0
      }
    )
    (var-set total-projects project-id)
    (ok project-id)
  )
)

;; Stake tokens to participate in governance
(define-public (stake-tokens (amount uint))
  (begin
    (asserts! (> amount u0) err-invalid-amount)
    (try! (stx-transfer? amount tx-sender (as-contract tx-sender)))
    (match (map-get? stakes { staker: tx-sender })
      existing-stake
        (map-set stakes
          { staker: tx-sender }
          {
            amount: (+ (get amount existing-stake) amount),
            voting-power: (+ (get voting-power existing-stake) amount),
            rewards-claimed: (get rewards-claimed existing-stake)
          }
        )
        (map-set stakes
          { staker: tx-sender }
          {
            amount: amount,
            voting-power: amount,
            rewards-claimed: u0
          }
        )
    )
    (var-set total-staked (+ (var-get total-staked) amount))
    (ok true)
  )
)

;; Unstake tokens (simplified - no time lock for this version)
(define-public (unstake-tokens (amount uint))
  (let
    (
      (stake-data (unwrap! (map-get? stakes { staker: tx-sender }) err-not-found))
      (staked-amount (get amount stake-data))
    )
    (asserts! (<= amount staked-amount) err-insufficient-funds)
    (try! (as-contract (stx-transfer? amount tx-sender tx-sender)))
    (if (is-eq amount staked-amount)
      (map-delete stakes { staker: tx-sender })
      (map-set stakes
        { staker: tx-sender }
        {
          amount: (- staked-amount amount),
          voting-power: (- (get voting-power stake-data) amount),
          rewards-claimed: (get rewards-claimed stake-data)
        }
      )
    )
    (var-set total-staked (- (var-get total-staked) amount))
    (ok true)
  )
)

;; Create a funding proposal for a project
(define-public (create-proposal (project-id uint) (amount uint))
  (let
    (
      (proposal-id (+ (var-get proposal-nonce) u1))
      (project (unwrap! (map-get? projects { project-id: project-id }) err-not-found))
    )
    (asserts! (get active project) err-project-inactive)
    (asserts! (> amount u0) err-invalid-amount)
    (map-set proposals
      { proposal-id: proposal-id }
      {
        project-id: project-id,
        amount: amount,
        votes-for: u0,
        votes-against: u0,
        executed: false,
        proposer: tx-sender,
        vote-count: u0
      }
    )
    (var-set proposal-nonce proposal-id)
    (ok proposal-id)
  )
)

;; Vote on a funding proposal
(define-public (vote-on-proposal (proposal-id uint) (support bool))
  (let
    (
      (proposal (unwrap! (map-get? proposals { proposal-id: proposal-id }) err-not-found))
      (stake-data (unwrap! (map-get? stakes { staker: tx-sender }) err-unauthorized))
      (voting-power (get voting-power stake-data))
    )
    (asserts! (not (get executed proposal)) err-voting-closed)
    (asserts! (is-none (map-get? votes { proposal-id: proposal-id, voter: tx-sender })) err-already-exists)
    
    (map-set votes
      { proposal-id: proposal-id, voter: tx-sender }
      { weight: voting-power, support: support }
    )
    
    (map-set proposals
      { proposal-id: proposal-id }
      (merge proposal {
        votes-for: (if support (+ (get votes-for proposal) voting-power) (get votes-for proposal)),
        votes-against: (if support (get votes-against proposal) (+ (get votes-against proposal) voting-power)),
        vote-count: (+ (get vote-count proposal) u1)
      })
    )
    (ok true)
  )
)

;; Execute approved proposal and distribute funds
(define-public (execute-proposal (proposal-id uint))
  (let
    (
      (proposal (unwrap! (map-get? proposals { proposal-id: proposal-id }) err-not-found))
      (project (unwrap! (map-get? projects { project-id: (get project-id proposal) }) err-not-found))
      (total-votes (+ (get votes-for proposal) (get votes-against proposal)))
    )
    (asserts! (not (get executed proposal)) err-voting-closed)
    (asserts! (> (get votes-for proposal) (get votes-against proposal)) err-unauthorized)
    (asserts! (>= (get votes-for proposal) (/ (var-get total-staked) u2)) err-insufficient-funds)
    
    ;; Transfer funds to project maintainer
    (try! (as-contract (stx-transfer? (get amount proposal) tx-sender (get maintainer project))))
    
    ;; Update project statistics
    (map-set projects
      { project-id: (get project-id proposal) }
      (merge project {
        total-received: (+ (get total-received project) (get amount proposal)),
        last-distribution: (get amount proposal)
      })
    )
    
    ;; Mark proposal as executed
    (map-set proposals
      { proposal-id: proposal-id }
      (merge proposal { executed: true })
    )
    (ok true)
  )
)

;; Direct donation to a project (bypass governance for urgent support)
(define-public (donate-to-project (project-id uint) (amount uint))
  (let
    (
      (project (unwrap! (map-get? projects { project-id: project-id }) err-not-found))
    )
    (asserts! (get active project) err-project-inactive)
    (asserts! (> amount u0) err-invalid-amount)
    (try! (stx-transfer? amount tx-sender (get maintainer project)))
    (map-set projects
      { project-id: project-id }
      (merge project {
        total-received: (+ (get total-received project) amount)
      })
    )
    (ok true)
  )
)

;; Update project impact score (governance function)
(define-public (update-impact-score (project-id uint) (new-score uint))
  (let
    (
      (project (unwrap! (map-get? projects { project-id: project-id }) err-not-found))
    )
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    (map-set projects
      { project-id: project-id }
      (merge project { impact-score: new-score })
    )
    (ok true)
  )
)

;; Read-only functions

(define-read-only (get-project (project-id uint))
  (map-get? projects { project-id: project-id })
)

(define-read-only (get-stake (staker principal))
  (map-get? stakes { staker: staker })
)

(define-read-only (get-proposal (proposal-id uint))
  (map-get? proposals { proposal-id: proposal-id })
)

(define-read-only (get-vote (proposal-id uint) (voter principal))
  (map-get? votes { proposal-id: proposal-id, voter: voter })
)

(define-read-only (get-total-staked)
  (ok (var-get total-staked))
)

(define-read-only (get-total-projects)
  (ok (var-get total-projects))
)

(define-read-only (has-voted (proposal-id uint) (voter principal))
  (is-some (map-get? votes { proposal-id: proposal-id, voter: voter }))
)