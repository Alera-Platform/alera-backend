import mongoose, { Schema, model, type Document, type Model } from 'mongoose';
import { ALL_ROLES, ROLES, type Role } from '../types/auth.js';

/**
 * Veritabanındaki User dokümanının yapısı.
 *
 * NOT: passwordHash asla API yanıtlarında dönmemelidir.
 * Bunun için aşağıda toJSON transform tanımlı.
 */
export interface UserAttributes {
  username: string;
  email: string;
  passwordHash: string;
  role: Role;
}

export interface UserDocument extends UserAttributes, Document {
  _id: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Statik metod tipleri (User.findByEmail gibi).
 */
export interface UserModel extends Model<UserDocument> {
  findByEmail(email: string): Promise<UserDocument | null>;
}

const userSchema = new Schema<UserDocument, UserModel>(
  {
    username: {
      type: String,
      required: [true, 'Kullanıcı adı zorunludur'],
      trim: true,
      minlength: [3, 'Kullanıcı adı en az 3 karakter olmalıdır'],
      maxlength: [32, 'Kullanıcı adı en fazla 32 karakter olabilir'],
      // Benzersizlik DB seviyesinde de garanti
      unique: true,
      index: true,
    },
    email: {
      type: String,
      required: [true, 'E-posta zorunludur'],
      trim: true,
      lowercase: true,
      unique: true,
      index: true,
      // RFC 5322'ye yakın basit kontrol (uygulama katmanında Zod daha sıkı)
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Geçersiz e-posta formatı'],
    },
    passwordHash: {
      type: String,
      required: true,
      // Sorgulardan otomatik dışla — açık şekilde .select('+passwordHash')
      // ile istenmediği sürece dönmez
      select: false,
    },
    role: {
      type: String,
      enum: ALL_ROLES,
      default: ROLES.USER,
      required: true,
    },
  },
  {
    timestamps: true,
    // API yanıtlarında dönen JSON gösterimini ayarla
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform: (_doc, ret) => {
        const out = ret as Record<string, unknown>;
        out.id = (out._id as { toString?: () => string } | undefined)?.toString?.();
        delete out._id;
        delete out.passwordHash; // güvenlik: hash asla sızdırılmaz
        return out;
      },
    },
    toObject: {
      virtuals: true,
      versionKey: false,
    },
  },
);

/**
 * Statik yardımcı: e-posta ile kullanıcı bul.
 * passwordHash'i de döndürür (login için gerekli).
 */
userSchema.statics.findByEmail = function (email: string) {
  return this.findOne({ email: email.toLowerCase() }).select('+passwordHash');
};

export const User = model<UserDocument, UserModel>('User', userSchema);
