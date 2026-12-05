import { ObjectId } from 'mongodb';
import config from '../config.js';
import { getDB } from '../helpers/db.js';

export default async function postViewing(req, res) {
  if (req.query.secret !== config.secret) {
    return res.status(403).json({ message: 'Forbidden: Invalid secret' });
  }

  const { customerId, _id, ...viewing } = req.body;
  if (!customerId) {
    return res.status(400).json({ message: 'Bad Request: Missing customerId' });
  }

  try {
    const viewingRecord = {
      ...viewing,
      movieId: ObjectId.createFromHexString(viewing.movieId?.$oid || viewing.movieId),
      viewedAt: new Date(viewing.viewedAt?.$date || viewing.viewedAt)
    };
    const db = await getDB();
    const viewings = db.collection(config.viewingsCollection);
    const customers = db.collection(config.customerCollection);
    const event = { ...viewingRecord, customerId, _id: _id === undefined ? new ObjectId() : _id };

    // Save the event and the customer's recent history together.
    await db.client.withSession(session => session.withTransaction(async () => {
      await viewings.insertOne(event, { session });
      await customers.updateOne(
        { _id: customerId },
        {
          $push: {
            viewedMovies: { $each: [viewingRecord], $position: 0, $slice: 50 }
          }
        },
        { session, upsert: true }
      );
    }));

    return res.status(200).json(req.body);
  } catch (error) {
    console.error('Error adding viewing:', error);
    return res.status(500).json({ message: 'Internal Server Error', error: error.message });
  }
}
