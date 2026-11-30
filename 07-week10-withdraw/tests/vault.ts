import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { createMint, createAccount, mintTo, getAccount } from "@solana/spl-token";
import {
  Keypair,
  PublicKey,
  LAMPORTS_PER_SOL,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import { assert } from "chai";
import { SimpleVault } from "../target/types/simple_vault";

const UNIT = 1_000_000;

describe("simple_vault", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.SimpleVault as Program<SimpleVault>;
  const admin = (provider.wallet as anchor.Wallet).payer;

  const alice = Keypair.generate();
  const bob = Keypair.generate();
  const guest = Keypair.generate();

  let tokenMint: PublicKey;
  let vault: PublicKey;
  let vaultTokens: PublicKey;
  let shareMint: PublicKey;

  const tokenAccount: Record<string, PublicKey> = {};
  const shareAccount: Record<string, PublicKey> = {};

  const cardFor = (owner: PublicKey) =>
    PublicKey.findProgramAddressSync(
      [Buffer.from("user_card"), vault.toBuffer(), owner.toBuffer()],
      program.programId
    )[0];

  const fund = async (target: PublicKey, lamports = 0.05 * LAMPORTS_PER_SOL) => {
    const tx = new Transaction().add(
      SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: target, lamports })
    );
    await provider.sendAndConfirm(tx, [admin]);
  };

  const deposit = (user: Keypair, amount: number) =>
    program.methods
      .deposit(new anchor.BN(amount))
      .accounts({
        vaultState: vault,
        userCard: cardFor(user.publicKey),
        vaultTokenAccount: vaultTokens,
        shareMint,
        userTokenAccount: tokenAccount[user.publicKey.toBase58()],
        userShareAccount: shareAccount[user.publicKey.toBase58()],
        user: user.publicKey,
      } as any)
      .signers([user])
      .rpc();

  const withdraw = (user: Keypair, shares: number) =>
    program.methods
      .withdraw(new anchor.BN(shares))
      .accounts({
        vaultState: vault,
        userCard: cardFor(user.publicKey),
        vaultTokenAccount: vaultTokens,
        shareMint,
        userTokenAccount: tokenAccount[user.publicKey.toBase58()],
        userShareAccount: shareAccount[user.publicKey.toBase58()],
        user: user.publicKey,
      } as any)
      .signers([user])
      .rpc();

  const expectError = async (call: () => Promise<unknown>, code: string) => {
    try {
      await call();
    } catch (e: any) {
      const got = e?.error?.errorCode?.code ?? e?.message ?? "";
      assert.include(String(got), code, `ждали ошибку ${code}, получили ${got}`);
      return;
    }
    assert.fail(`транзакция должна была упасть с ${code}`);
  };

  const expectAnyError = async (call: () => Promise<unknown>) => {
    try {
      await call();
    } catch {
      return;
    }
    assert.fail("транзакция должна была упасть");
  };

  before(async () => {
    await fund(alice.publicKey);
    await fund(bob.publicKey);
    await fund(guest.publicKey);

    tokenMint = await createMint(provider.connection, admin, admin.publicKey, null, 6);
    [vault] = PublicKey.findProgramAddressSync(
      [Buffer.from("vault"), tokenMint.toBuffer()],
      program.programId
    );
    [vaultTokens] = PublicKey.findProgramAddressSync(
      [Buffer.from("vault_tokens"), tokenMint.toBuffer()],
      program.programId
    );
    [shareMint] = PublicKey.findProgramAddressSync(
      [Buffer.from("share_mint"), tokenMint.toBuffer()],
      program.programId
    );

    for (const user of [alice, bob, guest]) {
      const key = user.publicKey.toBase58();
      tokenAccount[key] = await createAccount(provider.connection, admin, tokenMint, user.publicKey);
      shareAccount[key] = await createAccount(provider.connection, admin, shareMint, user.publicKey);
      await mintTo(provider.connection, admin, tokenMint, tokenAccount[key], admin, 1000 * UNIT);
    }
  });

  it("инициализирует хранилище с нулевыми счётчиками", async () => {
    await program.methods
      .initializeVault()
      .accounts({
        vaultState: vault,
        vaultTokenAccount: vaultTokens,
        shareMint,
        tokenMint,
        admin: admin.publicKey,
      } as any)
      .rpc();

    const state = await program.account.vaultState.fetch(vault);
    assert.equal(state.admin.toBase58(), admin.publicKey.toBase58());
    assert.equal(state.tokenMint.toBase58(), tokenMint.toBase58());
    assert.equal(state.vaultTokenAccount.toBase58(), vaultTokens.toBase58());
    assert.equal(state.shareMint.toBase58(), shareMint.toBase58());
    assert.equal(state.totalTokens.toNumber(), 0);
    assert.equal(state.totalShares.toNumber(), 0);
  });

  it("не даёт создать второе хранилище для того же mint", async () => {
    await expectAnyError(() =>
      program.methods
        .initializeVault()
        .accounts({
          vaultState: vault,
          vaultTokenAccount: vaultTokens,
          shareMint,
          tokenMint,
          admin: admin.publicKey,
        } as any)
        .rpc()
    );
  });

  it("создаёт карточки Alice и Bob", async () => {
    for (const user of [alice, bob]) {
      await program.methods
        .createUserCard()
        .accounts({ vaultState: vault, userCard: cardFor(user.publicKey), user: user.publicKey } as any)
        .signers([user])
        .rpc();

      const card = await program.account.userCard.fetch(cardFor(user.publicKey));
      assert.equal(card.owner.toBase58(), user.publicKey.toBase58());
      assert.equal(card.vault.toBase58(), vault.toBase58());
      assert.equal(card.deposited.toNumber(), 0);
      assert.equal(card.shares.toNumber(), 0);
    }
    assert.notEqual(cardFor(alice.publicKey).toBase58(), cardFor(bob.publicKey).toBase58());
  });

  it("не даёт завести вторую карточку на тот же кошелёк", async () => {
    await expectAnyError(() =>
      program.methods
        .createUserCard()
        .accounts({ vaultState: vault, userCard: cardFor(alice.publicKey), user: alice.publicKey } as any)
        .signers([alice])
        .rpc()
    );
  });

  it("первый депозит Alice даёт доли один к одному", async () => {
    await deposit(alice, 100 * UNIT);

    const shares = await getAccount(provider.connection, shareAccount[alice.publicKey.toBase58()]);
    assert.equal(shares.amount, BigInt(100 * UNIT));

    const card = await program.account.userCard.fetch(cardFor(alice.publicKey));
    assert.equal(card.deposited.toNumber(), 100 * UNIT);
    assert.equal(card.shares.toNumber(), 100 * UNIT);
  });

  it("второй депозит Bob считает доли по курсу и обновляет итоги", async () => {
    await deposit(bob, 50 * UNIT);

    const shares = await getAccount(provider.connection, shareAccount[bob.publicKey.toBase58()]);
    assert.equal(shares.amount, BigInt(50 * UNIT));

    const state = await program.account.vaultState.fetch(vault);
    assert.equal(state.totalTokens.toNumber(), 150 * UNIT);
    assert.equal(state.totalShares.toNumber(), 150 * UNIT);

    const onVault = await getAccount(provider.connection, vaultTokens);
    assert.equal(onVault.amount, BigInt(150 * UNIT));
  });

  it("депозит без карточки падает", async () => {
    await expectAnyError(() => deposit(guest, 10 * UNIT));
  });

  it("депозит на ноль падает с ZeroAmount", async () => {
    await expectError(() => deposit(alice, 0), "ZeroAmount");
  });

  it("частичный вывод Alice возвращает долю токенов", async () => {
    const before = (await getAccount(provider.connection, tokenAccount[alice.publicKey.toBase58()])).amount;

    await withdraw(alice, 50 * UNIT);

    const after = (await getAccount(provider.connection, tokenAccount[alice.publicKey.toBase58()])).amount;
    assert.equal(after - before, BigInt(50 * UNIT));

    const shares = await getAccount(provider.connection, shareAccount[alice.publicKey.toBase58()]);
    assert.equal(shares.amount, BigInt(50 * UNIT));

    const state = await program.account.vaultState.fetch(vault);
    assert.equal(state.totalTokens.toNumber(), 100 * UNIT);
    assert.equal(state.totalShares.toNumber(), 100 * UNIT);

    const card = await program.account.userCard.fetch(cardFor(alice.publicKey));
    assert.equal(card.deposited.toNumber(), 50 * UNIT);
    assert.equal(card.shares.toNumber(), 50 * UNIT);
  });

  it("полный вывод Bob сжигает его доли и возвращает все токены", async () => {
    await withdraw(bob, 50 * UNIT);

    const tokens = await getAccount(provider.connection, tokenAccount[bob.publicKey.toBase58()]);
    assert.equal(tokens.amount, BigInt(1000 * UNIT));

    const shares = await getAccount(provider.connection, shareAccount[bob.publicKey.toBase58()]);
    assert.equal(shares.amount, BigInt(0));

    const state = await program.account.vaultState.fetch(vault);
    assert.equal(state.totalTokens.toNumber(), 50 * UNIT);
    assert.equal(state.totalShares.toNumber(), 50 * UNIT);
  });

  it("вывод на ноль падает с ZeroShares", async () => {
    await expectError(() => withdraw(alice, 0), "ZeroShares");
  });

  it("вывод больше своих долей падает", async () => {
    await expectAnyError(() => withdraw(alice, 51 * UNIT));
  });

  it("вывод без карточки падает", async () => {
    await expectAnyError(() => withdraw(guest, 1 * UNIT));
  });
});
