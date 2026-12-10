import { Types } from "mongoose";
import { Category } from "../models/category.js";
function objectId(id: string) {
  if (!/^[a-f\d]{24}$/i.test(id)) throw new RangeError("Invalid identifier");
  return new Types.ObjectId(id);
}
export function findUserCategory(userId: string, categoryId: string) {
  return Category.findOne({
    userId: objectId(userId),
    _id: objectId(categoryId),
  })
    .lean()
    .exec();
}
