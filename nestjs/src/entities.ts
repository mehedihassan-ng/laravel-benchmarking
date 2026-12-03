import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';

// Postgres bigint arrives as a string; return numbers like the other apps.
const bigint = { to: (v: number) => v, from: (v: string | null) => (v === null ? null : Number(v)) };

@Entity('authors')
export class Author {
  @PrimaryColumn({ type: 'bigint', transformer: bigint })
  id: number;

  @Column()
  username: string;

  @Column({ type: 'timestamp', nullable: true })
  created_at: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  updated_at: Date | null;
}

@Entity('chirps')
export class Chirp {
  @PrimaryColumn({ type: 'bigint', transformer: bigint })
  id: number;

  @Column()
  text: string;

  @Column({ type: 'bigint', transformer: bigint })
  author_id: number;

  @Column({ type: 'timestamp', nullable: true })
  created_at: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  updated_at: Date | null;

  @ManyToOne(() => Author)
  @JoinColumn({ name: 'author_id' })
  author: Author;
}
