import { describe, it, expect, beforeEach } from 'vitest';

// Mock Clarinet SDK types
interface Account {
  address: string;
  balance: number;
}

interface ContractCall {
  contract: string;
  method: string;
  args: any[];
  sender: string;
}

interface ContractResponse {
  result: string;
  events: any[];
}

// Mock implementation of Clarinet chain interaction
class MockChain {
  private state: Map<string, any> = new Map();
  private accounts: Account[];
  
  constructor(accounts: Account[]) {
    this.accounts = accounts;
    this.state.set('total-projects', 0);
    this.state.set('total-staked', 0);
    this.state.set('proposal-nonce', 0);
    this.state.set('projects', new Map());
    this.state.set('stakes', new Map());
    this.state.set('proposals', new Map());
  }

  callReadOnly(contract: string, method: string, args: any[], sender: string): ContractResponse {
    const projects = this.state.get('projects');
    const stakes = this.state.get('stakes');
    
    if (method === 'get-project') {
      const projectId = args[0];
      return { 
        result: projects.has(projectId) ? `(some ${JSON.stringify(projects.get(projectId))})` : 'none',
        events: []
      };
    }
    
    if (method === 'get-stake') {
      const staker = args[0];
      return {
        result: stakes.has(staker) ? `(some ${JSON.stringify(stakes.get(staker))})` : 'none',
        events: []
      };
    }
    
    if (method === 'get-total-projects') {
      return { result: `(ok u${this.state.get('total-projects')})`, events: [] };
    }
    
    if (method === 'get-total-staked') {
      return { result: `(ok u${this.state.get('total-staked')})`, events: [] };
    }
    
    return { result: 'none', events: [] };
  }

  callPublic(contract: string, method: string, args: any[], sender: string): ContractResponse {
    const projects = this.state.get('projects');
    const stakes = this.state.get('stakes');
    const proposals = this.state.get('proposals');
    
    if (method === 'register-project') {
      const [name, repo] = args;
      const projectId = this.state.get('total-projects') + 1;
      projects.set(projectId, {
        maintainer: sender,
        name,
        repository: repo,
        totalReceived: 0,
        active: true,
        impactScore: 100,
        lastDistribution: 0
      });
      this.state.set('total-projects', projectId);
      return { result: `(ok u${projectId})`, events: [] };
    }
    
    if (method === 'stake-tokens') {
      const amount = args[0];
      const existing = stakes.get(sender) || { amount: 0, votingPower: 0, rewardsClaimed: 0 };
      stakes.set(sender, {
        amount: existing.amount + amount,
        votingPower: existing.votingPower + amount,
        rewardsClaimed: existing.rewardsClaimed
      });
      this.state.set('total-staked', this.state.get('total-staked') + amount);
      return { result: '(ok true)', events: [] };
    }
    
    if (method === 'create-proposal') {
      const [projectId, amount] = args;
      if (!projects.has(projectId)) {
        return { result: '(err u101)', events: [] };
      }
      const proposalId = this.state.get('proposal-nonce') + 1;
      proposals.set(proposalId, {
        projectId,
        amount,
        votesFor: 0,
        votesAgainst: 0,
        executed: false,
        proposer: sender,
        voteCount: 0
      });
      this.state.set('proposal-nonce', proposalId);
      return { result: `(ok u${proposalId})`, events: [] };
    }
    
    if (method === 'vote-on-proposal') {
      const [proposalId, support] = args;
      const proposal = proposals.get(proposalId);
      const stake = stakes.get(sender);
      
      if (!proposal || !stake) {
        return { result: '(err u101)', events: [] };
      }
      
      if (support) {
        proposal.votesFor += stake.votingPower;
      } else {
        proposal.votesAgainst += stake.votingPower;
      }
      proposal.voteCount += 1;
      
      return { result: '(ok true)', events: [] };
    }
    
    if (method === 'donate-to-project') {
      const [projectId, amount] = args;
      const project = projects.get(projectId);
      if (!project) {
        return { result: '(err u101)', events: [] };
      }
      project.totalReceived += amount;
      return { result: '(ok true)', events: [] };
    }
    
    return { result: '(err u100)', events: [] };
  }
}

describe('Open Source Sustainability Fund Contract', () => {
  let chain: MockChain;
  let deployer: Account;
  let user1: Account;
  let user2: Account;

  beforeEach(() => {
    deployer = { address: 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM', balance: 1000000 };
    user1 = { address: 'ST1SJ3DTE5DN7X54YDH5D64R3BCB6A2AG2ZQ8YPD5', balance: 1000000 };
    user2 = { address: 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG', balance: 1000000 };
    
    chain = new MockChain([deployer, user1, user2]);
  });

  describe('Project Registration', () => {
    it('should register a new project successfully', () => {
      const response = chain.callPublic(
        'sustainability-fund',
        'register-project',
        ['MyProject', 'github.com/user/myproject'],
        user1.address
      );
      
      expect(response.result).toBe('(ok u1)');
      
      const project = chain.callReadOnly(
        'sustainability-fund',
        'get-project',
        [1],
        user1.address
      );
      
      expect(project.result).toContain('MyProject');
    });

    it('should increment total projects counter', () => {
      chain.callPublic('sustainability-fund', 'register-project', 
        ['Project1', 'github.com/p1'], user1.address);
      chain.callPublic('sustainability-fund', 'register-project',
        ['Project2', 'github.com/p2'], user2.address);
      
      const total = chain.callReadOnly('sustainability-fund', 'get-total-projects', [], deployer.address);
      expect(total.result).toBe('(ok u2)');
    });
  });

  describe('Staking Mechanism', () => {
    it('should allow users to stake tokens', () => {
      const response = chain.callPublic(
        'sustainability-fund',
        'stake-tokens',
        [5000],
        user1.address
      );
      
      expect(response.result).toBe('(ok true)');
      
      const stake = chain.callReadOnly('sustainability-fund', 'get-stake', [user1.address], user1.address);
      expect(stake.result).toContain('5000');
    });

    it('should update total staked amount', () => {
      chain.callPublic('sustainability-fund', 'stake-tokens', [3000], user1.address);
      chain.callPublic('sustainability-fund', 'stake-tokens', [2000], user2.address);
      
      const total = chain.callReadOnly('sustainability-fund', 'get-total-staked', [], deployer.address);
      expect(total.result).toBe('(ok u5000)');
    });

    it('should accumulate stakes for same user', () => {
      chain.callPublic('sustainability-fund', 'stake-tokens', [1000], user1.address);
      chain.callPublic('sustainability-fund', 'stake-tokens', [1500], user1.address);
      
      const stake = chain.callReadOnly('sustainability-fund', 'get-stake', [user1.address], user1.address);
      expect(stake.result).toContain('2500');
    });
  });

  describe('Proposal System', () => {
    beforeEach(() => {
      chain.callPublic('sustainability-fund', 'register-project',
        ['TestProject', 'github.com/test'], user1.address);
    });

    it('should create a funding proposal', () => {
      const response = chain.callPublic(
        'sustainability-fund',
        'create-proposal',
        [1, 10000],
        user2.address
      );
      
      expect(response.result).toBe('(ok u1)');
    });

    it('should fail to create proposal for non-existent project', () => {
      const response = chain.callPublic(
        'sustainability-fund',
        'create-proposal',
        [999, 10000],
        user2.address
      );
      
      expect(response.result).toBe('(err u101)');
    });

    it('should allow stakers to vote on proposals', () => {
      chain.callPublic('sustainability-fund', 'stake-tokens', [5000], user1.address);
      chain.callPublic('sustainability-fund', 'create-proposal', [1, 10000], user2.address);
      
      const voteResponse = chain.callPublic(
        'sustainability-fund',
        'vote-on-proposal',
        [1, true],
        user1.address
      );
      
      expect(voteResponse.result).toBe('(ok true)');
    });
  });

  describe('Direct Donations', () => {
    it('should allow direct donations to projects', () => {
      chain.callPublic('sustainability-fund', 'register-project',
        ['DonationProject', 'github.com/donate'], user1.address);
      
      const response = chain.callPublic(
        'sustainability-fund',
        'donate-to-project',
        [1, 5000],
        user2.address
      );
      
      expect(response.result).toBe('(ok true)');
    });

    it('should fail donation to non-existent project', () => {
      const response = chain.callPublic(
        'sustainability-fund',
        'donate-to-project',
        [999, 5000],
        user2.address
      );
      
      expect(response.result).toBe('(err u101)');
    });
  });

  describe('Integration Flow', () => {
    it('should complete full funding cycle', () => {
      // Register project
      chain.callPublic('sustainability-fund', 'register-project',
        ['FullCycle', 'github.com/fullcycle'], user1.address);
      
      // Users stake tokens
      chain.callPublic('sustainability-fund', 'stake-tokens', [3000], user1.address);
      chain.callPublic('sustainability-fund', 'stake-tokens', [2000], user2.address);
      
      // Create proposal
      chain.callPublic('sustainability-fund', 'create-proposal', [1, 8000], user1.address);
      
      // Vote on proposal
      chain.callPublic('sustainability-fund', 'vote-on-proposal', [1, true], user1.address);
      chain.callPublic('sustainability-fund', 'vote-on-proposal', [1, true], user2.address);
      
      // Direct donation
      const donationResult = chain.callPublic('sustainability-fund', 'donate-to-project',
        [1, 1000], deployer.address);
      
      expect(donationResult.result).toBe('(ok true)');
    });
  });
});