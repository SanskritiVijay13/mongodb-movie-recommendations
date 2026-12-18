import { ObjectId } from 'mongodb';
import config from '../config.js';
import { getDB } from '../helpers/db.js';

export default async function movieDismissal(req, res) {
  if (!req.query.secret || req.query.secret !== config.secret) {
    return res.status(403).json({ message: 'Forbidden. Must include correct secret.' });
  }

  const { customerId, movieId } = req.body || {};
  if (typeof customerId !== 'string' || !customerId.trim() ||
      typeof movieId !== 'string' || !/^[a-f0-9]{24}$/i.test(movieId)) {
    return res.status(400).json({ message: 'A customerId and valid movieId are required.' });
  }

  try {
    const db = await getDB();
    const customers = db.collection(config.customerCollection);
    const id = new ObjectId(movieId);
    const dismiss = req.method === 'PUT';
    await customers.updateOne(
      { _id: customerId },
      dismiss ? { $addToSet: { dismissedMovieIds: id } } : { $pull: { dismissedMovieIds: id } },
      { upsert: dismiss }
    );
    return res.status(204).end();
  } catch (error) {
    console.error('Movie dismissal failed:', error);
    return res.status(500).json({ message: 'Could not update movie dismissal.' });
  }
}
